#!/usr/bin/env node
// Build the test set: invented sentences spoken by Piper voices on this machine, saved as 16 kHz mono WAV
// with the true text next to each file (name.gt.txt). No recording of a real person is used.
//
// Usage: node testset/make-testset.mjs --piper <piper> --ar-voice <ar_JO-kareem-medium.onnx> --en-voice <en_US-ljspeech-medium.onnx>
// The result is written to testset/audio/. Piper output can differ slightly between versions.

import { parseArgs } from "node:util";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { findPiper, speak } from "../src/speak.js";
import { decodeWav, encodeWav, resample } from "../src/audio.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "audio");
const RATE = 16000;

const { values: v } = parseArgs({ options: { piper: { type: "string" }, "ar-voice": { type: "string" }, "en-voice": { type: "string" } } });
const lines = (await readFile(join(HERE, "sentences.tsv"), "utf8")).split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
const piper = await findPiper({ path: v.piper });
await mkdir(OUT, { recursive: true });

// A fixed pseudo-random sequence, so the noise is the same every time.
let seed = 12345;
function noise() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  const u = seed / 2147483648;
  seed = (seed * 1103515245 + 12345) % 2147483648;
  const w = seed / 2147483648;
  return Math.sqrt(-2 * Math.log(u + 1e-12)) * Math.cos(2 * Math.PI * w);
}

const rms = (s) => Math.sqrt(s.reduce((a, x) => a + x * x, 0) / Math.max(1, s.length));

async function synth(voice, text, speed) {
  const tmp = join(tmpdir(), `local-voice-testset-${process.pid}.wav`);
  await speak(piper, voice, text, tmp, { lengthScale: speed, sentenceSilence: 0.4 });
  const { samples, sampleRate } = decodeWav(await readFile(tmp));
  await rm(tmp, { force: true });
  return resample(samples, sampleRate, RATE);
}

for (const line of lines) {
  // id <TAB> voice (ar|en|none) <TAB> speed <TAB> effect (clean|noise10|silence) <TAB> text
  const [id, voiceKey, speedText, effect, text] = line.split("\t");
  let samples;
  if (voiceKey === "none") {
    samples = new Float64Array(RATE * 8);
  } else {
    const voice = voiceKey === "ar" ? v["ar-voice"] : v["en-voice"];
    // " || " in the text means a pause of one second between parts (a short meeting).
    const parts = [];
    for (const part of text.split(" || ")) {
      parts.push(await synth(voice, part, Number(speedText)));
      parts.push(new Float64Array(RATE));
    }
    samples = new Float64Array(parts.reduce((a, p) => a + p.length, RATE / 2));
    let at = RATE / 4;
    for (const p of parts) {
      samples.set(p, at);
      at += p.length;
    }
  }
  if (effect === "noise10" || effect === "silence") {
    // noise10: white noise 10 dB below the speech. silence: very quiet noise only.
    const level = effect === "silence" ? 0.002 : rms(samples) / Math.sqrt(10);
    for (let i = 0; i < samples.length; i++) samples[i] += noise() * level;
  }
  await writeFile(join(OUT, `${id}.wav`), encodeWav(samples, RATE));
  await writeFile(join(OUT, `${id}.gt.txt`), voiceKey === "none" ? "" : `${text.split(" || ").join("\n")}\n`, "utf8");
  console.log(`${id}: ${(samples.length / RATE).toFixed(1)} s`);
}
