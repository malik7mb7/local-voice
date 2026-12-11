// Regression tests for the safety and correctness rules added after the independent review.

import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { resolveProgram, programCandidates, withTemp } from "../src/proc.js";
import { findWhisper } from "../src/engines/whisper-cli.js";
import { sniffFormat, inspectAudio } from "../src/audio.js";
import { findSamples } from "../src/bench.js";
import { toSrt, toVtt, toCues } from "../src/subtitles.js";
import { assertLocal } from "../src/net.js";
import { cleanText, cleanSegments, collapseRepeats } from "../src/clean.js";
import { createEngine, transcribeFile, engineSegments } from "../src/transcribe.js";
import { main, sameFile } from "../src/cli.js";
import { EngineError, LocalOnlyError } from "../src/errors.js";
import { FAKE_WHISPER, FAKE_FFMPEG, tempDir, fakeAudio, fakeModel, memoryIo } from "./helpers.js";

const win = process.platform === "win32";
const exeName = (n) => (win ? `${n}.exe` : n);

function plantProgram(dir, name) {
  const path = join(dir, exeName(name));
  writeFileSync(path, win ? "MZ" : "#!/bin/sh\necho planted\n", { mode: 0o755 });
  return path;
}

test("bare program names are looked up in absolute PATH folders only, never the current folder", async (t) => {
  const planted = tempDir();
  plantProgram(planted, "whisper-cli");
  const before = process.cwd();
  process.chdir(planted);
  t.after(() => process.chdir(before));
  // Not on PATH: the copy in the current folder is not used.
  assert.equal(await resolveProgram("whisper-cli", { env: { PATH: "" } }), null);
  // A relative PATH entry (".", or empty) means the current folder and is skipped too.
  assert.equal(await resolveProgram("whisper-cli", { env: { PATH: `.${win ? ";" : ":"}` } }), null);
  assert.deepEqual(await programCandidates({ name: "whisper-cli", env: { PATH: "." } }), []);
  // In an absolute PATH folder it is found, with its full path.
  const onPath = tempDir();
  const real = plantProgram(onPath, "whisper-cli");
  assert.equal((await resolveProgram("whisper-cli", { env: { PATH: onPath } })).toLowerCase(), real.toLowerCase());
  // A path the user gives is used as it is.
  assert.equal(await resolveProgram(join("tools", "whisper-cli")), join("tools", "whisper-cli"));
  // findWhisper with nothing on PATH explains it is missing instead of running the planted copy.
  await assert.rejects(findWhisper({ env: { PATH: "" } }), (e) => e instanceof EngineError && /was not found/.test(e.message));
});

test("on Windows only .exe and .com files are started for a bare name", { skip: !win }, async () => {
  const dir = tempDir();
  writeFileSync(join(dir, "ffmpeg.cmd"), "@echo planted");
  writeFileSync(join(dir, "ffmpeg.bat"), "@echo planted");
  assert.equal(await resolveProgram("ffmpeg", { env: { PATH: dir } }), null);
});

test("on Windows a LOCAL_VOICE_TEMP folder is limited to its owner", { skip: !win }, async () => {
  const root = tempDir();
  const env = { ...process.env, LOCAL_VOICE_TEMP: root };
  const { execFileSync } = await import("node:child_process");
  await withTemp(
    async (dir) => {
      writeFileSync(join(dir, "a.txt"), "x");
      assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "x");
      const acl = execFileSync("C:\\Windows\\System32\\icacls.exe", [dir]).toString();
      assert.match(acl, /OWNER RIGHTS:\(OI\)\(CI\)\(F\)/);
      assert.doesNotMatch(acl, /BUILTIN\\Users/);
    },
    { env },
  );
  assert.deepEqual(readdirSync(root), []);
});

test("Ogg Opus voice notes and AMR-WB files go through ffmpeg; .opus files are found by bench", async () => {
  const page = Buffer.alloc(64);
  page.write("OggS", 0, "latin1");
  page.write("OpusHead", 28, "latin1");
  assert.equal(sniffFormat(page), "opus");
  const vorbis = Buffer.alloc(64);
  vorbis.write("OggS", 0, "latin1");
  vorbis.write("\x01vorbis", 28, "latin1");
  assert.equal(sniffFormat(vorbis), "ogg");
  assert.equal(sniffFormat(Buffer.from("#!AMR-WB\n\x00\x00", "latin1")), "amr");
  const dir = tempDir();
  writeFileSync(join(dir, "note.opus"), page);
  writeFileSync(join(dir, "note.gt.txt"), "نص");
  assert.equal((await inspectAudio(join(dir, "note.opus"))).needsFfmpeg, true);
  assert.deepEqual((await findSamples(dir)).map((s) => s.id), ["note"]);
});

test("an Opus file is converted with ffmpeg before whisper-cli sees it", async (t) => {
  const dir = tempDir();
  const page = Buffer.alloc(64);
  page.write("OggS", 0, "latin1");
  page.write("OpusHead", 28, "latin1");
  const audio = join(dir, "voice-note.ogg");
  writeFileSync(audio, Buffer.concat([page, Buffer.from("TEXT:مرحبا", "utf8")]));
  const log = join(dir, "ffmpeg.log");
  process.env.FAKE_FFMPEG_LOG = log;
  t.after(() => delete process.env.FAKE_FFMPEG_LOG);
  const env = { ...process.env, LOCAL_VOICE_TEMP: dir };
  const engine = await createEngine({ whisperCommand: FAKE_WHISPER, ffmpegCommand: FAKE_FFMPEG, model: fakeModel(dir), env });
  const tr = await transcribeFile(engine, audio);
  assert.equal(tr.text, "مرحبا");
  const args = readFileSync(log, "utf8");
  assert.match(args, /-protocol_whitelist/);
  assert.match(args, /file:/);
});

test("SRT and VTT never contain an arrow that would end the timing line", () => {
  const segs = [{ start: 0, end: 1, text: "a ---> b ----> c --> d" }];
  for (const out of [toSrt(segs, { bom: false }), toVtt(segs)]) {
    const body = out.split("\n").filter((l) => !/^\d\d:\d\d/.test(l));
    assert.equal(body.some((l) => l.includes("-->")), false, out);
  }
});

test("a cue never ends where it starts after rounding, and engine times must be numbers", () => {
  const cues = toCues([{ start: 1.0005, end: 1.0005, text: "قصير" }]);
  assert.ok(Math.round(cues[0].end * 1000) > Math.round(cues[0].start * 1000));
  const vtt = toVtt([{ start: 1.0005, end: 1.0005, text: "قصير" }]);
  const [from, to] = vtt.split("\n")[2].split(" --> ");
  assert.notEqual(from, to);
  assert.throws(() => toVtt([{ start: "x", end: 1, text: "a" }]), RangeError);
  assert.throws(() => engineSegments([{ start: Number.NaN, end: 1, text: "a" }]), EngineError);
  assert.throws(() => engineSegments([{ start: 0, end: "later", text: "a" }]), EngineError);
  assert.deepEqual(engineSegments([{ start: "0.5", end: 1, text: 3 }]), [{ start: 0.5, end: 1, text: "3" }]);
});

test("transcribe stops with an engine error when the engine gives no valid times", async () => {
  const dir = tempDir();
  const audio = fakeAudio(dir, "a.wav", JSON.stringify([["x", 1000, "نص"]]));
  const engine = await createEngine({ whisperCommand: FAKE_WHISPER, model: fakeModel(dir), env: { ...process.env, LOCAL_VOICE_TEMP: dir } });
  await assert.rejects(transcribeFile(engine, audio), EngineError);
});

test("the proxy check also reads this process's environment, which fetch uses", (t) => {
  const saved = { NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY, HTTP_PROXY: process.env.HTTP_PROXY };
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.NODE_USE_ENV_PROXY = "1";
  process.env.HTTP_PROXY = "http://proxy.example:3128";
  assert.throws(() => assertLocal("http://127.0.0.1:8080", { env: {} }), LocalOnlyError);
});

test("an output that is an input in another letter case is refused", async () => {
  const dir = tempDir();
  const audio = fakeAudio(dir, "rec.wav", "hello world");
  const before = readFileSync(audio);
  const sameOnThisSystem = win || process.platform === "darwin";
  assert.equal(await sameFile(audio, join(dir, "REC.WAV"), "win32"), true);
  const io = memoryIo({ env: { LOCAL_VOICE_MODEL: fakeModel(dir), LOCAL_VOICE_TEMP: dir } });
  const code = await main(["transcribe", audio, "--out", join(dir, "REC.WAV"), "--force"], io);
  if (sameOnThisSystem) {
    assert.equal(code, 2);
    assert.match(io.err, /is also an input/);
  }
  assert.deepEqual(readFileSync(audio), before);
});

test("Arabic cleanup keeps emphasis, pauses, line breaks, codes and file names", () => {
  assert.equal(cleanText("لا لا لا لا").text, "لا لا لا لا");
  assert.equal(collapseRepeats("نعم نعم نعم نعم نعم نعم نعم نعم").removed, 7);
  assert.equal(cleanText("سطر أول\nسطر ثان", { normalize: true }).text, "سطر اول\nسطر ثان");
  assert.equal(cleanText("COVID-19 و MP4 و v1.9.6 في 2024", { digits: "arabic" }).text, "COVID-19 و MP4 و v1.9.6 في ٢٠٢٤");
  assert.equal(cleanText("افتح الملف .env الآن").text, "افتح الملف .env الآن");
  assert.equal(cleanText("مرحبا ، كيف الحال ؟").text, "مرحبا، كيف الحال؟");
  const two = cleanSegments([
    { start: 0, end: 1, text: "نعم" },
    { start: 5, end: 6, text: "نعم" },
  ]);
  assert.equal(two.segments.length, 2);
  const loop = cleanSegments([
    { start: 0, end: 1, text: "نعم" },
    { start: 1.5, end: 2, text: "نعم" },
  ]);
  assert.equal(loop.segments.length, 1);
});

test("doctor checks a voice given with --voice", async () => {
  const dir = tempDir();
  const env = { LOCAL_VOICE_MODEL: fakeModel(dir), LOCAL_VOICE_TEMP: dir };
  let io = memoryIo({ env });
  assert.equal(await main(["doctor", "--voice", join(dir, "missing.onnx")], io), 3);
  assert.match(io.out, /FAIL {2}voice: Voice file not found/);
  mkdirSync(join(dir, "v"));
  writeFileSync(join(dir, "v", "x.onnx"), "x");
  writeFileSync(join(dir, "v", "x.onnx.json"), "{}");
  io = memoryIo({ env });
  assert.equal(await main(["doctor", "--voice", join(dir, "v", "x.onnx")], io), 0);
  assert.match(io.out, /ok {4}voice: x\.onnx/);
});
