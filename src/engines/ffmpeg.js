// Optional ffmpeg step for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus files: converts them on this machine to a
// 16 kHz mono WAV in a temporary folder. ffmpeg is only used if it is installed.

import { join } from "node:path";
import { stat } from "node:fs/promises";
import { run, errorDetail, programCandidates } from "../proc.js";
import { EngineError } from "../errors.js";

/** Find ffmpeg: the given path, then LOCAL_VOICE_FFMPEG, then ffmpeg on PATH. Returns { command } or null. */
export async function findFfmpeg({ path, command, env = process.env } = {}) {
  const candidates = await programCandidates({ command, path, envValue: env.LOCAL_VOICE_FFMPEG, name: "ffmpeg", env });
  for (const c of candidates) {
    try {
      const r = await run(c, ["-hide_banner", "-version"], { timeoutMs: 15_000 });
      const m = `${r.stdout}`.match(/ffmpeg version (\S+)/i);
      if (r.code === 0 && m) return { command: c, version: m[1] };
    } catch {
      // not this one
    }
  }
  return null;
}

/**
 * Convert `audio` to 16 kHz mono 16-bit WAV inside `dir`. Returns an audio record for the new file.
 * The input is passed as "file:<path>", and only the file protocol is allowed, so ffmpeg never reads from the network.
 */
export async function convertToWav(ffmpeg, audio, dir, { timeoutMs = 3 * 60 * 60 * 1000 } = {}) {
  const out = join(dir, "converted.wav");
  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file", "-i", `file:${audio.path}`, "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", "-y", out];
  const r = await run(ffmpeg.command, args, { timeoutMs });
  if (r.code !== 0) {
    const detail = errorDetail(r.stderr) || r.stderr.trim().split(/\r?\n/).pop()?.slice(0, 200);
    throw new EngineError(`ffmpeg could not convert ${audio.path} (exit code ${r.code}).${detail ? ` ${detail}` : ""}`);
  }
  const info = await stat(out).catch(() => null);
  if (!info || info.size <= 44) throw new EngineError(`ffmpeg found no audio in ${audio.path}`);
  return { path: out, format: "wav", size: info.size, needsFfmpeg: false, wav: { encoding: "pcm", channels: 1, sampleRate: 16000, bits: 16 } };
}
