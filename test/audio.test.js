import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { sniffFormat, inspectAudio, encodeWav, decodeWav, wavInfo, resample } from "../src/audio.js";
import { InputError } from "../src/errors.js";
import { tempDir } from "./helpers.js";

const b = (...bytes) => Buffer.from(bytes);
const s = (text) => Buffer.from(text, "latin1");

test("sniffFormat knows audio files by their first bytes", () => {
  assert.equal(sniffFormat(encodeWav(new Float64Array(4))), "wav");
  assert.equal(sniffFormat(s("fLaC\0\0\0\x22")), "flac");
  assert.equal(sniffFormat(s("OggS\0\x02")), "ogg");
  assert.equal(sniffFormat(s("ID3\x04\0\0")), "mp3");
  assert.equal(sniffFormat(b(0xff, 0xfb, 0x90, 0x00)), "mp3"); // MPEG-1 layer III
  assert.equal(sniffFormat(b(0xff, 0xfd, 0x90, 0x00)), "mp3"); // MPEG-1 layer II
  assert.equal(sniffFormat(b(0xff, 0xf1, 0x50, 0x80)), "aac"); // ADTS
  assert.equal(sniffFormat(s("\0\0\0\x20ftypM4A \0\0")), "mp4");
  assert.equal(sniffFormat(s("\0\0\0\x14ftyp3gp4\0\0")), "3gp");
  assert.equal(sniffFormat(b(0x1a, 0x45, 0xdf, 0xa3, 0x01)), "webm");
  assert.equal(sniffFormat(s("#!AMR\n\x3c")), "amr");
});

test("sniffFormat refuses other files", () => {
  assert.equal(sniffFormat(s("RIFF\0\0\0\0AVI LIST")), null);
  assert.equal(sniffFormat(s("%PDF-1.7")), null);
  assert.equal(sniffFormat(b(0x89, 0x50, 0x4e, 0x47)), null);
  assert.equal(sniffFormat(b(0xff, 0xe0)), null); // reserved layer
  assert.equal(sniffFormat(Buffer.alloc(0)), null);
});

test("inspectAudio checks existence, size and type", async () => {
  const dir = tempDir();
  await assert.rejects(inspectAudio(join(dir, "missing.wav")), (e) => e instanceof InputError && /not found/.test(e.message));
  await assert.rejects(inspectAudio(dir), /Not a file/);
  writeFileSync(join(dir, "empty.wav"), "");
  await assert.rejects(inspectAudio(join(dir, "empty.wav")), /empty/);
  writeFileSync(join(dir, "notes.mp3"), "just text, not audio");
  await assert.rejects(inspectAudio(join(dir, "notes.mp3")), /not a supported audio file/);
  writeFileSync(join(dir, "a.wav"), encodeWav(new Float64Array(16000), 16000));
  const a = await inspectAudio(join(dir, "a.wav"));
  assert.equal(a.format, "wav");
  assert.equal(a.needsFfmpeg, false);
  assert.deepEqual(a.wav, { encoding: "pcm", channels: 1, sampleRate: 16000, bits: 16 });
  writeFileSync(join(dir, "talk.m4a"), s("\0\0\0\x20ftypM4A \0\0\0\0"));
  assert.equal((await inspectAudio(join(dir, "talk.m4a"))).needsFfmpeg, true);
});

test("WAV encode and decode round trip, and wavInfo skips other chunks", () => {
  const samples = Float64Array.from([0, 0.5, -0.5, 1, -1]);
  const wav = encodeWav(samples, 8000);
  const back = decodeWav(wav);
  assert.equal(back.sampleRate, 8000);
  assert.deepEqual([...back.samples].map((x) => Math.round(x * 100) / 100), [0, 0.5, -0.5, 1, -1]);
  // A LIST chunk before fmt.
  const list = Buffer.concat([s("LIST"), b(3, 0, 0, 0), s("abc"), b(0)]);
  const odd = Buffer.concat([wav.subarray(0, 12), list, wav.subarray(12)]);
  assert.equal(wavInfo(odd).sampleRate, 8000);
  assert.equal(decodeWav(odd).samples.length, 5);
  assert.throws(() => decodeWav(s("OggS\0\0\0\0")), /Not a WAV/);
});

test("resample keeps the length in proportion and the level", () => {
  const src = new Float64Array(22050).fill(0.25);
  const out = resample(src, 22050, 16000);
  assert.equal(out.length, 16000);
  assert.ok(out.every((x) => Math.abs(x - 0.25) < 1e-9));
  assert.equal(resample(src, 16000, 16000).length, 22050);
});
