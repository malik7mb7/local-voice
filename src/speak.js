// Text to speech with Piper on this machine (https://github.com/OHF-Voice/piper1-gpl). Piper is a separate
// program; local-voice only runs it. Used to build test sets and to read text aloud.

import { writeFile, stat, open } from "node:fs/promises";
import { join } from "node:path";
import { run, withTemp, errorDetail, programCandidates } from "./proc.js";
import { EngineError, InputError } from "./errors.js";

const MAX_TEXT = 100_000;

/** Find a working piper: the given path, then LOCAL_VOICE_PIPER, then piper on PATH. Returns { command, version }. */
export async function findPiper({ path, command, env = process.env } = {}) {
  const candidates = await programCandidates({ command, path, envValue: env.LOCAL_VOICE_PIPER, name: "piper", env });
  for (const c of candidates) {
    try {
      const r = await run(c, ["--version"], { timeoutMs: 60_000, env: utf8Env(env) });
      const m = `${r.stdout}\n${r.stderr}`.match(/(?:piper\s+)?v?(\d+\.\d+(?:\.\d+)?)/i);
      if (r.code === 0 && m) return { command: c, version: m[1] };
    } catch {
      // not this one
    }
  }
  const where = path || env.LOCAL_VOICE_PIPER;
  throw new EngineError(where ? `piper did not run from ${where}. Check the path.` : "Piper was not found. Install it with: pip install piper-tts (see README), or pass --piper with the full path.");
}

/** Piper is a Python program: on Windows it reads text in the system code page unless UTF-8 mode is on. */
function utf8Env(env) {
  return { ...env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" };
}

/** Check that a voice file is a Piper voice (.onnx with its .onnx.json next to it). */
export async function checkVoice(voice) {
  if (!voice) throw new InputError("No voice given. Download a Piper voice (see README) and pass --voice <file.onnx>, or set LOCAL_VOICE_VOICE.");
  if (!/\.onnx$/i.test(voice)) throw new InputError(`${voice} is not a Piper voice; it must be an .onnx file`);
  for (const p of [voice, `${voice}.json`]) {
    const info = await stat(p).catch(() => null);
    if (!info?.isFile()) throw new InputError(`Voice file not found: ${p}${p.endsWith(".json") ? " (Piper needs the .onnx.json file next to the .onnx file)" : ""}`);
  }
  return voice;
}

/**
 * Speak `text` into a WAV file at `out` with Piper. Options: lengthScale (speed, 1 = normal, smaller = faster),
 * sentenceSilence (seconds after each sentence). The text goes through a UTF-8 file, not the command line.
 */
export async function speak(piper, voice, text, out, { lengthScale, sentenceSilence, timeoutMs = 10 * 60 * 1000, env = process.env } = {}) {
  const t = String(text).trim();
  if (!t) throw new InputError("There is no text to speak");
  if (t.length > MAX_TEXT) throw new InputError(`The text is longer than ${MAX_TEXT} characters; split it first`);
  for (const [name, v, lo, hi] of [
    ["--speed", lengthScale, 0.25, 4],
    ["--pause", sentenceSilence, 0, 10],
  ]) {
    if (v !== undefined && !(Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi)) throw new InputError(`${name} must be a number from ${lo} to ${hi}`);
  }
  await checkVoice(voice);
  return withTemp(
    async (dir) => {
      const input = join(dir, "text.txt");
      await writeFile(input, `${t}\n`, "utf8");
      const args = ["-m", voice, "-i", input, "-f", out];
      if (lengthScale !== undefined) args.push("--length-scale", String(lengthScale));
      if (sentenceSilence !== undefined) args.push("--sentence-silence", String(sentenceSilence));
      const r = await run(piper.command, args, { timeoutMs, env: utf8Env(env) });
      if (r.code !== 0) {
        const detail = errorDetail(r.stderr) || r.stderr.trim().split(/\r?\n/).pop()?.slice(0, 200);
        throw new EngineError(`Piper could not speak the text (exit code ${r.code}).${detail ? ` ${detail}` : ""}`);
      }
      const fh = await open(out, "r").catch(() => null);
      if (!fh) throw new EngineError("Piper finished but wrote no WAV file");
      try {
        const { size } = await fh.stat();
        if (size <= 44) throw new EngineError("Piper wrote an empty WAV file");
        return { path: out, bytes: size };
      } finally {
        await fh.close();
      }
    },
    { env },
  );
}
