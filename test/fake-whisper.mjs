// A stand-in for whisper.cpp's whisper-cli, for tests. It never listens to the audio.
// The test "recordings" are a real audio signature followed by "TEXT:" and what to return:
// either plain text (one segment) or a JSON array of [startMs, endMs, text].
// Markers: FAIL (exit 1 with an error), NOJSON (exit 0 but write nothing), SLEEP (hang).

import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const args = process.argv.slice(2);
if (process.env.FAKE_WHISPER_LOG) appendFileSync(process.env.FAKE_WHISPER_LOG, JSON.stringify(args) + "\n");

if (args.includes("--version")) {
  console.log("whisper.cpp version: 1.9.6-fake");
  process.exit(0);
}
const opt = (name) => args[args.indexOf(name) + 1];
const raw = readFileSync(opt("-f")).toString("utf8");
const at = raw.indexOf("TEXT:");
const payload = at === -1 ? "" : raw.slice(at + 5);
if (payload.includes("FAIL")) {
  console.error("error: failed to read audio data");
  process.exit(1);
}
if (payload.includes("SLEEP")) await new Promise((r) => setTimeout(r, 10_000));
if (payload.includes("NOJSON")) process.exit(0);

let items;
try {
  items = JSON.parse(payload);
} catch {
  items = [[0, 2000, payload]];
}
const transcription = items.map(([from, to, text]) => ({ timestamps: {}, offsets: { from, to }, text }));
const lang = opt("-l");
writeFileSync(`${opt("-of")}.json`, JSON.stringify({ params: { language: lang }, result: { language: lang === "auto" ? "ar" : lang }, transcription }), "utf8");
