// A stand-in for ffmpeg, for tests: "converts" by copying the TEXT: payload into a WAV file.

import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const args = process.argv.slice(2);
if (process.env.FAKE_FFMPEG_LOG) appendFileSync(process.env.FAKE_FFMPEG_LOG, JSON.stringify(args) + "\n");
if (args.includes("-version")) {
  console.log("ffmpeg version 7.1-fake Copyright (c) 2000-2024 the FFmpeg developers");
  process.exit(0);
}
const input = args[args.indexOf("-i") + 1];
if (!input.startsWith("file:")) {
  console.error("expected a file: input");
  process.exit(1);
}
const raw = readFileSync(input.slice(5)).toString("utf8");
if (raw.includes("BROKEN")) {
  console.error("Invalid data found when processing input");
  process.exit(1);
}
const at = raw.indexOf("TEXT:");
const h = Buffer.alloc(44);
h.write("RIFF", 0, "latin1");
h.write("WAVEfmt ", 8, "latin1");
h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20);
h.writeUInt16LE(1, 22);
h.writeUInt32LE(16000, 24);
h.writeUInt32LE(32000, 28);
h.writeUInt16LE(2, 32);
h.writeUInt16LE(16, 34);
h.write("data", 36, "latin1");
writeFileSync(args[args.length - 1], Buffer.concat([h, Buffer.alloc(32), Buffer.from(at === -1 ? "" : raw.slice(at), "utf8")]));
