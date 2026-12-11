import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { main, VERSION } from "../src/cli.js";
import { tempDir, fakeAudio, fakeModel, memoryIo } from "./helpers.js";

const TEMP = tempDir();
process.env.LOCAL_VOICE_TEMP = TEMP;

const SEGMENTS = JSON.stringify([[0, 2500, " صباح الخير جميعا"], [2500, 5000, "Excel هو البرنامج"]]);

function setup() {
  const dir = tempDir();
  const model = fakeModel(dir);
  return { dir, model, env: { LOCAL_VOICE_MODEL: model } };
}

test("--version and --help", async () => {
  let io = memoryIo();
  assert.equal(await main(["--version"], io), 0);
  assert.equal(io.out, `${VERSION}\n`);
  io = memoryIo();
  assert.equal(await main(["--help"], io), 0);
  assert.match(io.out, /local-voice transcribe <audio\.\.\.>/);
  io = memoryIo();
  assert.equal(await main([], io), 2);
});

test("transcribe prints text, JSON, SRT and VTT", async () => {
  const { dir, env } = setup();
  const audio = fakeAudio(dir, "meeting.wav", SEGMENTS);
  let io = memoryIo({ env });
  assert.equal(await main(["transcribe", audio], io), 0);
  assert.equal(io.out, "صباح الخير جميعا\nExcel هو البرنامج\n");
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", audio, "--format", "json"], io), 0);
  const json = JSON.parse(io.out);
  assert.equal(json.version, 1);
  assert.equal(json.segments.length, 2);
  assert.equal(json.engine, "whisper-cli");
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", audio, "--format", "srt"], io), 0);
  assert.equal(io.out, "\uFEFF1\n00:00:00,000 --> 00:00:02,500\nصباح الخير جميعا\n\n2\n00:00:02,500 --> 00:00:05,000\n\u200FExcel هو البرنامج\n");
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", audio, "--format", "vtt", "--rtl", "never", "--max-chars", "10"], io), 0);
  assert.equal(io.out, "WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nصباح الخير\nجميعا\n\n00:00:02.500 --> 00:00:05.000\nExcel هو\nالبرنامج\n");
});

test("transcribe writes files with --out and --out-dir and will not overwrite without --force", async () => {
  const { dir, env } = setup();
  const a = fakeAudio(dir, "a.wav", "أولا");
  const b = fakeAudio(dir, "b.mp3", "ثانيا", Buffer.from("ID3\x04\0\0\0\0\0\0", "latin1"));
  const out = join(dir, "a.srt");
  let io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, "--format", "srt", "--out", out], io), 0);
  assert.match(readFileSync(out, "utf8"), /أولا/);
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, "--out", out], io), 2);
  assert.match(io.err, /exists\. Use --force/);
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, "--out", out, "--force"], io), 0);
  assert.equal(readFileSync(out, "utf8"), "أولا\n");
  const outDir = join(dir, "texts");
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, b, "--out-dir", outDir], io), 0);
  assert.deepEqual(readdirSync(outDir).sort(), ["a.txt", "b.txt"]);
  assert.equal(readFileSync(join(outDir, "b.txt"), "utf8"), "ثانيا\n");
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, b, "--out", out], io), 2);
  assert.match(io.err, /--out takes one input/);
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, "--out", a, "--force"], io), 2);
  assert.match(io.err, /also an input/);
  const a2 = fakeAudio(join(dir, "texts"), "a.ogg", "x", Buffer.from("OggS\0\0\0\0", "latin1"));
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, a2, "--out-dir", join(dir, "same"), "--force"], io), 2);
  assert.match(io.err, /same file/);
});

test("transcribe of several files prints a header for each and goes on after a bad file", async () => {
  const { dir, env } = setup();
  const a = fakeAudio(dir, "a.wav", "واحد");
  const bad = join(dir, "bad.wav");
  writeFileSync(bad, "not audio");
  const io = memoryIo({ env });
  assert.equal(await main(["transcribe", a, bad], io), 3);
  assert.match(io.out, /== .*a\.wav ==\nواحد\n/);
  assert.match(io.err, /bad\.wav: .*not a supported audio file/);
});

test("transcribe reports notes about Whisper loops, and --keep-repeats keeps them", async () => {
  const { dir, env } = setup();
  const audio = fakeAudio(dir, "loop.wav", "شكرا لكم شكرا لكم شكرا لكم شكرا لكم شكرا لكم");
  let io = memoryIo({ env });
  assert.equal(await main(["transcribe", audio], io), 0);
  assert.equal(io.out, "شكرا لكم\n");
  assert.match(io.err, /Removed 4 repeated phrases/);
  io = memoryIo({ env });
  assert.equal(await main(["transcribe", audio, "--keep-repeats"], io), 0);
  assert.equal(io.out, "شكرا لكم شكرا لكم شكرا لكم شكرا لكم شكرا لكم\n");
});

test("wrong input gives exit code 2 and a clear message", async () => {
  const { dir, env } = setup();
  const audio = fakeAudio(dir, "a.wav", "x");
  const cases = [
    [["transcribe"], /at least one audio file/],
    [["transcribe", audio, "--format", "docx"], /--format must be one of/],
    [["transcribe", audio, "--digits", "roman"], /--digits must be/],
    [["transcribe", audio, "--rtl", "left"], /--rtl must be/],
    [["transcribe", audio, "--max-chars", "5"], /--max-chars must be a whole number from 10 to 200/],
    [["transcribe", audio, "--timeout", "-1"], /--timeout/],
    [["transcribe", audio, "--engine", "cloud"], /Unknown engine/],
    [["transcribe", audio, "--lang", "Arabic"], /--lang/],
    [["transcribe", audio, "--engine", "whisper-server", "--threads", "4"], /--threads is for whisper-cli/],
    [["transcribe", audio, "--voice", "x.onnx"], /transcribe does not take --voice/],
    [["clean", "--json"], /clean does not take --json/],
    [["transcribe", audio, "--nope"], /Unknown option/],
    [["dance"], /unknown command "dance"/],
  ];
  for (const [args, re] of cases) {
    const io = memoryIo({ env });
    assert.equal(await main(args, io), 2, args.join(" "));
    assert.match(io.err, re, args.join(" "));
  }
  const io = memoryIo({ env: {} });
  assert.equal(await main(["transcribe", audio], io), 2);
  assert.match(io.err, /No model given/);
});

test("transcribe refuses a remote server with exit code 3 before reading audio", async () => {
  const io = memoryIo({ env: {} });
  assert.equal(await main(["transcribe", "does-not-matter.wav", "--engine", "whisper-server", "--url", "https://asr.example.com"], io), 3);
  assert.match(io.err, /Refusing to send audio to https:\/\/asr\.example\.com/);
  const io2 = memoryIo({ env: { NODE_USE_ENV_PROXY: "1", HTTP_PROXY: "http://proxy:3128" } });
  assert.equal(await main(["transcribe", "x.wav", "--engine", "whisper-server"], io2), 3);
  assert.match(io2.err, /proxy/);
});

test("subtitles remakes SRT or VTT from a JSON transcript", async () => {
  const { dir, env } = setup();
  const audio = fakeAudio(dir, "m.wav", SEGMENTS);
  const json = join(dir, "m.json");
  assert.equal(await main(["transcribe", audio, "--format", "json", "--out", json], memoryIo({ env })), 0);
  let io = memoryIo();
  assert.equal(await main(["subtitles", json, "--format", "vtt", "--max-lines", "1", "--max-chars", "12"], io), 0);
  assert.match(io.out, /^WEBVTT\n\n00:00:00\.000 --> /);
  assert.equal(io.out.split("-->").length - 1, 4);
  io = memoryIo();
  assert.equal(await main(["subtitles", json], io), 0);
  assert.match(io.out, /^\uFEFF1\n/);
  const bad = join(dir, "bad.json");
  writeFileSync(bad, '{"text":"x"}');
  io = memoryIo();
  assert.equal(await main(["subtitles", bad], io), 2);
  assert.match(io.err, /not a local-voice transcript/);
  writeFileSync(bad, "{");
  io = memoryIo();
  assert.equal(await main(["subtitles", bad], io), 2);
  assert.match(io.err, /not a JSON file/);
  io = memoryIo();
  assert.equal(await main(["subtitles", json, "--format", "txt"], io), 2);
});

test("clean reads a file or standard input", async () => {
  const { dir } = setup();
  let io = memoryIo({ stdin: "\uFEFFالاجتماع  \u200Fيوم ١٥ ،  آذار" });
  assert.equal(await main(["clean", "--digits", "latin"], io), 0);
  assert.equal(io.out, "الاجتماع يوم 15، آذار\n");
  const f = join(dir, "t.txt");
  writeFileSync(f, "إِلَى الإدارة");
  io = memoryIo();
  assert.equal(await main(["clean", f, "--normalize"], io), 0);
  assert.equal(io.out, "الي الادارة\n");
  io = memoryIo({ stdin: "نص  من الإدخال" });
  assert.equal(await main(["clean", "-"], io), 0);
  assert.equal(io.out, "نص من الإدخال\n");
  io = memoryIo();
  assert.equal(await main(["clean", join(dir, "none.txt")], io), 2);
});

test("speak writes a WAV with Piper", async () => {
  const { dir } = setup();
  const voice = join(dir, "v.onnx");
  writeFileSync(voice, "x");
  writeFileSync(`${voice}.json`, "{}");
  const out = join(dir, "hello.wav");
  let io = memoryIo({ env: { LOCAL_VOICE_VOICE: voice } });
  assert.equal(await main(["speak", "مرحبا", "بكم", "--out", out], io), 0);
  assert.ok(existsSync(out));
  assert.match(io.err, /wrote .*hello\.wav/);
  io = memoryIo({ env: { LOCAL_VOICE_VOICE: voice } });
  assert.equal(await main(["speak", "مرحبا", "--out", out], io), 2);
  assert.match(io.err, /exists/);
  const txt = join(dir, "t.txt");
  writeFileSync(txt, "نص من ملف");
  io = memoryIo();
  assert.equal(await main(["speak", "--file", txt, "--voice", voice, "--out", out, "--force", "--speed", "0.9"], io), 0);
  for (const [args, re] of [
    [["speak", "x"], /--out/],
    [["speak", "x", "--out", "a.mp3"], /end in \.wav/],
    [["speak", "--out", "a.wav"], /Give the text/],
    [["speak", "x", "--file", txt, "--out", "a.wav"], /not both/],
    [["speak", "x", "--out", join(dir, "n.wav"), "--speed", "fast", "--voice", voice], /--speed must be a number/],
    [["speak", "x", "--out", join(dir, "n.wav")], /No voice given/],
  ]) {
    io = memoryIo();
    assert.equal(await main(args, io), 2, args.join(" "));
    assert.match(io.err, re);
  }
});

test("bench measures a folder and reports silence clips apart", async () => {
  const { dir, env } = setup();
  const set = join(dir, "set");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(set);
  fakeAudio(set, "01-a.wav", "على سلم أن ترسل التقرير");
  writeFileSync(join(set, "01-a.gt.txt"), "على سلمى أن ترسل التقرير.\n");
  fakeAudio(set, "02-silence.wav", "شكرا للمشاهدة");
  writeFileSync(join(set, "02-silence.gt.txt"), "");
  fakeAudio(set, "03-no-truth.wav", "x");
  let io = memoryIo({ env });
  assert.equal(await main(["bench", set, "--json"], io), 0);
  const r = JSON.parse(io.out);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].wer, 40);
  assert.equal(r.rows[0].nwer, 20);
  assert.equal(r.silence[0].extraWords, 2);
  assert.equal(r.total.samples, 1);
  io = memoryIo({ env });
  assert.equal(await main(["bench", set], io), 0);
  assert.match(io.out, /\| 01-a \| 0 \| /);
  assert.match(io.out, /\| 02-silence \| 0 \| 2 \| شكرا للمشاهدة \|/);
  io = memoryIo({ env });
  assert.equal(await main(["bench", join(dir, "missing")], io), 2);
  assert.match(io.err, /Folder not found/);
});

test("doctor reports what is ready", async () => {
  const { env, dir } = setup();
  let io = memoryIo({ env });
  assert.equal(await main(["doctor", "--json"], io), 0);
  const r = JSON.parse(io.out);
  assert.equal(r.ready, true);
  assert.deepEqual(r.checks.map((c) => [c.name, c.ok]), [["temporary folder", true], ["whisper-cli", true], ["model", true], ["ffmpeg", true], ["piper", true]]);
  io = memoryIo({ env: {} });
  assert.equal(await main(["doctor", "--whisper", join(dir, "none.exe")], io), 3);
  assert.match(io.out, /FAIL  whisper-cli/);
  assert.match(io.out, /FAIL  model: No model given/);
  assert.match(io.out, /Not ready/);
  io = memoryIo({ env: { ...env, LOCAL_VOICE_TEMP: join(dir, "no-such-folder") } });
  assert.equal(await main(["doctor"], io), 3);
  assert.match(io.out, /FAIL  temporary folder: .*does not exist/);
  io = memoryIo({ env: {} });
  assert.equal(await main(["doctor", "--engine", "whisper-server", "--url", "http://10.1.2.3:8080"], io), 3);
  assert.match(io.out, /FAIL  whisper-server: Refusing/);
});

test("a transcript with a segment that is not an object is wrong input, exit 2", async () => {
  const dir = tempDir();
  const bad = join(dir, "null.json");
  for (const segments of ["[null]", "[1]", '["x"]']) {
    writeFileSync(bad, `{"segments":${segments}}`);
    const io = memoryIo();
    assert.equal(await main(["subtitles", bad], io), 2, segments);
    assert.match(io.err, /Segment 1 has no valid start and end times/);
  }
});

test("clean says when it removed repeated phrases", async () => {
  const loop = "شكرا شكرا شكرا شكرا شكرا شكرا شكرا شكرا";
  let io = memoryIo({ stdin: loop });
  assert.equal(await main(["clean"], io), 0);
  assert.equal(io.out, "شكرا\n");
  assert.match(io.err, /^Removed 7 repeated phrases\. Use --keep-repeats to keep them\.\n$/);
  io = memoryIo({ stdin: loop });
  assert.equal(await main(["clean", "--keep-repeats"], io), 0);
  assert.equal(io.err, "");
  io = memoryIo({ stdin: "نص عادي" });
  assert.equal(await main(["clean"], io), 0);
  assert.equal(io.err, "");
});
