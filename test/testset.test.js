// The shipped test set: every sentence has its audio and true text, the audio is 16 kHz mono 16-bit,
// and the texts are the ones in sentences.tsv.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { wavInfo, decodeWav } from "../src/audio.js";

const DIR = fileURLToPath(new URL("../testset/", import.meta.url));
const rows = readFileSync(join(DIR, "sentences.tsv"), "utf8")
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => l.split("\t"));

test("sentences.tsv has five columns and unique ids", () => {
  assert.ok(rows.length >= 15);
  for (const r of rows) assert.equal(r.length, 5, r[0]);
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length);
});

test("every sentence has a 16 kHz mono WAV and the matching true text", () => {
  const files = new Set(readdirSync(join(DIR, "audio")));
  for (const [id, voice, , , text] of rows) {
    assert.ok(files.has(`${id}.wav`), id);
    const wav = readFileSync(join(DIR, "audio", `${id}.wav`));
    assert.deepEqual(wavInfo(wav), { encoding: "pcm", channels: 1, sampleRate: 16000, bits: 16 }, id);
    const seconds = decodeWav(wav).samples.length / 16000;
    assert.ok(seconds > 1 && seconds < 60, id);
    const gt = readFileSync(join(DIR, "audio", `${id}.gt.txt`), "utf8");
    assert.equal(gt, voice === "none" ? "" : `${text.split(" || ").join("\n")}\n`, id);
  }
  assert.equal(files.size, rows.length * 2);
});
