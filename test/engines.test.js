import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { findWhisper, checkModel, cliSettings, parseCliJson } from "../src/engines/whisper-cli.js";
import { parseVerboseJson } from "../src/engines/whisper-server.js";
import { createEngine, transcribeFile, segmentsOf } from "../src/transcribe.js";
import { findPiper, speak, checkVoice } from "../src/speak.js";
import { tempRoot, hasNonAscii, run } from "../src/proc.js";
import { InputError, EngineError } from "../src/errors.js";
import { FAKE_WHISPER, FAKE_PIPER, FAKE_FFMPEG, tempDir, fakeAudio, fakeModel } from "./helpers.js";

// Each test file uses its own temporary root, so leftovers are easy to see (and other runs do not interfere).
const TEMP = tempDir();
process.env.LOCAL_VOICE_TEMP = TEMP;
const leftovers = () => readdirSync(TEMP);

test("findWhisper reads the version, and explains when it is missing", async () => {
  assert.deepEqual(await findWhisper({ command: FAKE_WHISPER }), { command: FAKE_WHISPER, version: "1.9.6-fake" });
  await assert.rejects(findWhisper({ path: join(tempDir(), "nope.exe") }), /did not run from/);
  await assert.rejects(findWhisper({ env: { PATH: "" } }), /was not found/);
});

test("checkModel wants a whisper.cpp model with a plain path on Windows", async () => {
  const dir = tempDir();
  await assert.rejects(checkModel(undefined), /No model given/);
  await assert.rejects(checkModel(join(dir, "missing.bin")), /not found/);
  writeFileSync(join(dir, "x.bin"), "GGUF....");
  await assert.rejects(checkModel(join(dir, "x.bin")), /not a whisper.cpp model/);
  const good = fakeModel(dir);
  assert.equal(await checkModel(good), good);
  const arabic = fakeModel(dir, "نموذج.bin");
  await assert.rejects(checkModel(arabic, { platform: "win32" }), (e) => e instanceof InputError && /outside A-Z/.test(e.message));
  assert.equal(await checkModel(arabic, { platform: "linux" }), arabic);
});

test("cliSettings checks options", () => {
  assert.equal(cliSettings().lang, "auto");
  assert.throws(() => cliSettings({ lang: "arabic" }), InputError);
  assert.throws(() => cliSettings({ lang: "ar;rm" }), InputError);
  assert.throws(() => cliSettings({ threads: "0" }), InputError);
  assert.throws(() => cliSettings({ threads: "2.5" }), InputError);
  assert.throws(() => cliSettings({ prompt: "x".repeat(1001) }), InputError);
  assert.equal(cliSettings({ threads: "4" }).threads, "4");
});

test("parseCliJson and parseVerboseJson read segments in seconds", () => {
  const cli = parseCliJson(JSON.stringify({ result: { language: "ar" }, transcription: [{ offsets: { from: 1500, to: 3200 }, text: " نص" }] }));
  assert.deepEqual(cli, { language: "ar", segments: [{ start: 1.5, end: 3.2, text: " نص" }] });
  assert.throws(() => parseCliJson("{"), EngineError);
  assert.deepEqual(parseCliJson("{}").segments, []);
  assert.deepEqual(parseVerboseJson({ text: "hello", duration: 2 }).segments, [{ start: 0, end: 2, text: "hello" }]);
  assert.throws(() => parseVerboseJson(null), EngineError);
  assert.throws(() => parseVerboseJson({}), /no text/);
});

test("whisper-cli engine passes the options and returns a clean transcript", async () => {
  const dir = tempDir();
  const log = join(dir, "log.jsonl");
  process.env.FAKE_WHISPER_LOG = log;
  try {
    const engine = await createEngine({ whisperCommand: FAKE_WHISPER, model: fakeModel(dir), lang: "ar", threads: "2", prompt: "سلمى، العقد" });
    const audio = fakeAudio(dir, "اجتماع.wav", JSON.stringify([[0, 1500, " مرحبا  بكم"], [1500, 3000, "  "], [3000, 4200, "الاجتماع ١٥ \u200Fآذار"]]));
    const t = await transcribeFile(engine, audio, { digits: "latin" });
    assert.deepEqual(t.segments, [{ start: 0, end: 1.5, text: "مرحبا بكم" }, { start: 3, end: 4.2, text: "الاجتماع 15 آذار" }]);
    assert.equal(t.text, "مرحبا بكم\nالاجتماع 15 آذار");
    assert.equal(t.file, "اجتماع.wav");
    assert.equal(t.model, "ggml-test.bin");
    assert.equal(t.language, "ar");
    const args = JSON.parse(readFileSync(log, "utf8").trim().split("\n").pop());
    const at = (flag) => args[args.indexOf(flag) + 1];
    assert.equal(at("-l"), "ar");
    assert.equal(at("-t"), "2");
    assert.ok(args.includes("-oj") && args.includes("-np"));
    assert.match(at("-of"), /[\\/]out$/);
    assert.equal(args[args.indexOf("--prompt") + 1], "سلمى، العقد");
    // The audio is copied to a plain temporary name, so whisper-cli never sees the Arabic file name.
    assert.match(args[args.indexOf("-f") + 1], /local-voice-[0-9a-f]{16}[\\/]input\.wav$/);
    assert.ok(!hasNonAscii(at("-f").slice(TEMP.length)));
    assert.deepEqual(leftovers(), []);
  } finally {
    delete process.env.FAKE_WHISPER_LOG;
  }
});

test("whisper-cli failures are clear and leave no temporary folder", async () => {
  const dir = tempDir();
  const engine = await createEngine({ whisperCommand: FAKE_WHISPER, model: fakeModel(dir) });
  await assert.rejects(transcribeFile(engine, fakeAudio(dir, "a.wav", "FAIL")), (e) => e instanceof EngineError && /exit code 1.*failed to read audio/.test(e.message));
  await assert.rejects(transcribeFile(engine, fakeAudio(dir, "b.wav", "NOJSON")), /wrote no JSON/);
  const slow = await createEngine({ whisperCommand: FAKE_WHISPER, model: fakeModel(dir), timeoutMs: 500 });
  await assert.rejects(transcribeFile(slow, fakeAudio(dir, "c.wav", "SLEEP")), /did not finish within 1 s/);
  assert.deepEqual(leftovers(), []);
});

test("other formats go through ffmpeg when it is there, with a file: input", async () => {
  const dir = tempDir();
  const log = join(dir, "ff.jsonl");
  process.env.FAKE_FFMPEG_LOG = log;
  try {
    const m4a = fakeAudio(dir, "call.m4a", "مكالمة قصيرة", Buffer.from("\0\0\0\x20ftypM4A \0\0\0\0", "latin1"));
    const engine = await createEngine({ whisperCommand: FAKE_WHISPER, model: fakeModel(dir), ffmpegCommand: FAKE_FFMPEG });
    const t = await transcribeFile(engine, m4a);
    assert.equal(t.text, "مكالمة قصيرة");
    const ffArgs = JSON.parse(readFileSync(log, "utf8").trim().split("\n").pop());
    assert.equal(ffArgs[ffArgs.indexOf("-i") + 1], `file:${m4a}`);
    assert.deepEqual(ffArgs.slice(ffArgs.indexOf("-ar"), ffArgs.indexOf("-ar") + 4), ["-ar", "16000", "-ac", "1"]);
    const broken = fakeAudio(dir, "bad.m4a", "BROKEN", Buffer.from("\0\0\0\x20ftypM4A \0\0\0\0", "latin1"));
    await assert.rejects(transcribeFile(engine, broken), /ffmpeg could not convert.*Invalid data/);
    const none = await createEngine({ whisperCommand: FAKE_WHISPER, model: fakeModel(dir), ffmpeg: join(dir, "no-ffmpeg.exe") });
    await assert.rejects(transcribeFile(none, m4a), (e) => e instanceof InputError && /needs ffmpeg/.test(e.message));
    assert.deepEqual(leftovers(), []);
  } finally {
    delete process.env.FAKE_FFMPEG_LOG;
  }
});

test("tempRoot refuses a non-ASCII temporary folder on Windows and LOCAL_VOICE_TEMP fixes it", () => {
  assert.throws(() => tempRoot({}, "C:\\Users\\مالك\\AppData\\Local\\Temp", "win32"), /LOCAL_VOICE_TEMP/);
  assert.equal(tempRoot({ LOCAL_VOICE_TEMP: "C:\\voice-temp" }, "C:\\Users\\مالك\\Temp", "win32"), "C:\\voice-temp");
  assert.equal(tempRoot({}, "/home/مالك/tmp", "linux"), "/home/مالك/tmp");
});

test("run caps output and reports a missing program", async () => {
  const r = await run([process.execPath, "-e", "process.stdout.write('x'.repeat(5000))"], [], { maxOutput: 100 });
  assert.equal(r.code, 0);
  assert.ok(r.stdout.length <= 5000 && r.stdout.length >= 100);
  await assert.rejects(run(["definitely-not-a-program-xyz"], []), /ENOENT/);
});

test("segmentsOf accepts only transcripts with valid times", () => {
  assert.deepEqual(segmentsOf({ segments: [{ start: 0, end: 1, text: "a" }] }), [{ start: 0, end: 1, text: "a" }]);
  assert.throws(() => segmentsOf({ text: "a" }), /not a local-voice transcript/);
  assert.throws(() => segmentsOf({ segments: [{ start: "x", end: 1 }] }), /Segment 1/);
  assert.throws(() => segmentsOf({ segments: [{ start: -1, end: 1 }] }), /Segment 1/);
});

test("Piper: found by version, fed a UTF-8 file in UTF-8 mode, options checked", async () => {
  const dir = tempDir();
  const log = join(dir, "piper.jsonl");
  process.env.FAKE_PIPER_LOG = log;
  try {
    const piper = await findPiper({ command: FAKE_PIPER });
    assert.equal(piper.version, "1.9.0");
    const voice = join(dir, "ar_JO-kareem-medium.onnx");
    writeFileSync(voice, "onnx");
    await assert.rejects(checkVoice(voice), /\.onnx\.json/);
    writeFileSync(`${voice}.json`, "{}");
    const out = join(dir, "out.wav");
    const r = await speak(piper, voice, "  مرحبا بكم في الاجتماع  ", out, { lengthScale: 0.9, sentenceSilence: 0.5 });
    assert.equal(r.path, out);
    assert.ok(r.bytes > 44);
    const entry = JSON.parse(readFileSync(log, "utf8").trim());
    assert.equal(entry.text, "مرحبا بكم في الاجتماع\n");
    assert.equal(entry.utf8, "1");
    assert.deepEqual(entry.args.slice(-4), ["--length-scale", "0.9", "--sentence-silence", "0.5"]);
    await assert.rejects(speak(piper, voice, "FAIL", out), /Piper could not speak.*failed to phonemize/);
    await assert.rejects(speak(piper, voice, "   ", out), /no text/);
    await assert.rejects(speak(piper, voice, "x", out, { lengthScale: 9 }), /--speed/);
    await assert.rejects(speak(piper, join(dir, "v.txt"), "x", out), /not a Piper voice/);
    await assert.rejects(findPiper({ path: join(dir, "nope") }), /did not run from/);
    assert.deepEqual(leftovers(), []);
  } finally {
    delete process.env.FAKE_PIPER_LOG;
  }
});
