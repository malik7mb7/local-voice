// A stand-in for Piper, for tests: writes a short WAV and records the text it was given.
// Marker in the text: FAIL (exit 1).

import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("1.9.0");
  process.exit(0);
}
const opt = (name) => args[args.indexOf(name) + 1];
const text = readFileSync(opt("-i"), "utf8");
if (process.env.FAKE_PIPER_LOG) appendFileSync(process.env.FAKE_PIPER_LOG, JSON.stringify({ args, text, utf8: process.env.PYTHONUTF8 }) + "\n");
if (text.includes("FAIL")) {
  console.error("RuntimeError: failed to phonemize");
  process.exit(1);
}
const n = 2205;
const data = Buffer.alloc(n * 2);
const h = Buffer.alloc(44);
h.write("RIFF", 0, "latin1");
h.writeUInt32LE(36 + data.length, 4);
h.write("WAVEfmt ", 8, "latin1");
h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20);
h.writeUInt16LE(1, 22);
h.writeUInt32LE(22050, 24);
h.writeUInt32LE(44100, 28);
h.writeUInt16LE(2, 32);
h.writeUInt16LE(16, 34);
h.write("data", 36, "latin1");
h.writeUInt32LE(data.length, 40);
writeFileSync(opt("-f"), Buffer.concat([h, data]));
