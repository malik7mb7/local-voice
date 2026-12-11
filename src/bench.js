// Measure an engine on a folder of recordings that each have a true text next to them (name.gt.txt).
// An empty .gt.txt marks a clip with no speech: there the tool counts the words the engine invented.

import { readdir, readFile } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import { transcribeFile } from "./transcribe.js";
import { score } from "./metrics.js";
import { decodeWav } from "./audio.js";
import { InputError } from "./errors.js";

const AUDIO_EXT = new Set([".wav", ".mp3", ".flac", ".ogg", ".m4a", ".mp4", ".webm", ".aac", ".amr", ".3gp", ".opus"]);

/** Pairs of { audio, truth, id } in a folder, sorted by name. Audio without a .gt.txt is skipped. */
export async function findSamples(dir) {
  let names;
  try {
    names = (await readdir(dir)).sort();
  } catch (e) {
    throw new InputError(e.code === "ENOENT" ? `Folder not found: ${dir}` : `Cannot read the folder ${dir} (${e.code ?? e.message})`);
  }
  const set = new Set(names);
  const out = [];
  for (const n of names) {
    if (!AUDIO_EXT.has(extname(n).toLowerCase())) continue;
    const id = basename(n, extname(n));
    if (set.has(`${id}.gt.txt`)) out.push({ audio: join(dir, n), truth: join(dir, `${id}.gt.txt`), id });
  }
  return out;
}

const pct = (x) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 10);

async function durationOf(path) {
  try {
    const { samples, sampleRate } = decodeWav(await readFile(path));
    return Math.round((samples.length / sampleRate) * 10) / 10;
  } catch {
    return null;
  }
}

/**
 * Run the engine on every sample. Returns { engine, rows, total, silence }.
 * Rows have cer/wer (exact) and ncer/nwer (normalized), as percentages, plus the time taken.
 * Silence clips (empty true text) are reported apart, with the number of invented words.
 * The transcript gets the same cleaning as with `transcribe` (clean options) before it is scored.
 */
export async function runBench(engine, dir, clean = {}, { onRow } = {}) {
  const samples = await findSamples(dir);
  if (!samples.length) throw new InputError(`No recordings with a matching .gt.txt file in ${dir}`);
  const rows = [];
  const silence = [];
  const sums = { chars: 0, charEdits: 0, words: 0, wordEdits: 0, nChars: 0, nCharEdits: 0, nWords: 0, nWordEdits: 0, ms: 0, audio: 0 };
  for (const s of samples) {
    const truth = (await readFile(s.truth, "utf8")).replace(/^\uFEFF/, "");
    const t0 = performance.now();
    const tr = await transcribeFile(engine, s.audio, clean);
    const ms = Math.round(performance.now() - t0);
    const seconds = await durationOf(s.audio);
    const exact = score(truth, tr.text);
    if (!exact.chars) {
      const row = { id: s.id, silence: true, extraWords: exact.extraWords, text: tr.text, ms, seconds };
      silence.push(row);
      onRow?.(row);
      continue;
    }
    const norm = score(truth, tr.text, { normalized: true });
    const row = { id: s.id, cer: pct(exact.cer), wer: pct(exact.wer), ncer: pct(norm.cer), nwer: pct(norm.wer), ms, seconds, text: tr.text };
    rows.push(row);
    onRow?.(row);
    sums.chars += exact.chars;
    sums.charEdits += exact.charEdits;
    sums.words += exact.words;
    sums.wordEdits += exact.wordEdits;
    sums.nChars += norm.chars;
    sums.nCharEdits += norm.charEdits;
    sums.nWords += norm.words;
    sums.nWordEdits += norm.wordEdits;
    sums.ms += ms;
    if (seconds) sums.audio += seconds;
  }
  const total = rows.length
    ? {
        samples: rows.length,
        cer: pct(sums.charEdits / sums.chars),
        wer: pct(sums.wordEdits / sums.words),
        ncer: pct(sums.nCharEdits / sums.nChars),
        nwer: pct(sums.nWordEdits / sums.nWords),
        ms: sums.ms,
        audioSeconds: Math.round(sums.audio * 10) / 10,
      }
    : null;
  return { engine: engine.describe, rows, total, silence };
}

/** A Markdown table of the results. */
export function formatBench({ engine, rows, total, silence = [] }) {
  const sec = (x) => (x === null || x === undefined ? "-" : String(x));
  const lines = [`Engine: ${engine}`, ""];
  if (rows.length) {
    lines.push(
      "| Sample | Audio s | CER % | WER % | CER % (normalized) | WER % (normalized) | Time ms |",
      "|---|---:|---:|---:|---:|---:|---:|",
      ...rows.map((r) => `| ${r.id} | ${sec(r.seconds)} | ${r.cer} | ${r.wer} | ${r.ncer} | ${r.nwer} | ${r.ms} |`),
      `| **All ${total.samples}** | ${total.audioSeconds} | **${total.cer}** | **${total.wer}** | **${total.ncer}** | **${total.nwer}** | ${total.ms} |`,
    );
  }
  if (silence.length) {
    lines.push("", "| Clip with no speech | Audio s | Invented words | Text |", "|---|---:|---:|---|");
    for (const r of silence) lines.push(`| ${r.id} | ${sec(r.seconds)} | ${r.extraWords} | ${(r.text || "-").replace(/\|/g, "\\|").replace(/\n/g, " ")} |`);
  }
  return lines.join("\n");
}
