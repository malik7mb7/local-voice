// whisper.cpp engine: runs the whisper-cli program on this machine. Nothing is sent anywhere.
// whisper-cli on Windows cannot open paths with letters outside ASCII, so the audio is copied into a
// private temporary folder with a plain name, and the result is read from a JSON file written there.

import { copyFile, readFile, open } from "node:fs/promises";
import { join } from "node:path";
import { run, withTemp, hasNonAscii, errorDetail, programCandidates } from "../proc.js";
import { EngineError, InputError } from "../errors.js";

const LANG_RE = /^(auto|[a-z]{2,3})$/;
const MODEL_MAGIC = "lmgg"; // the first bytes of a whisper.cpp ggml model file

async function tryVersion(command) {
  try {
    const r = await run(command, ["--version"], { timeoutMs: 15_000 });
    const text = `${r.stdout}\n${r.stderr}`;
    const m = text.match(/whisper\.cpp version:\s*([\w.-]+)/i);
    if (r.code === 0 && m) return m[1];
    // Older builds have no --version; their help text names the audio formats.
    if (/supported audio formats/i.test(text)) return "unknown";
    return null;
  } catch {
    return null;
  }
}

/**
 * Find a working whisper-cli. Order: the given path, then LOCAL_VOICE_WHISPER, then whisper-cli on PATH.
 * Returns { command, version }.
 */
export async function findWhisper({ path, command, env = process.env } = {}) {
  const candidates = await programCandidates({ command, path, envValue: env.LOCAL_VOICE_WHISPER, name: "whisper-cli", env });
  for (const c of candidates) {
    const version = await tryVersion(c);
    if (version) return { command: c, version };
  }
  const where = path || env.LOCAL_VOICE_WHISPER;
  throw new EngineError(
    where
      ? `whisper-cli did not run from ${where}. Check the path.`
      : "whisper-cli (whisper.cpp) was not found. Install it (see README), or pass --whisper with the full path to whisper-cli.",
  );
}

/** Check a model file: it must exist, look like a whisper.cpp ggml model, and (on Windows) have a plain path. */
export async function checkModel(path, { platform = process.platform } = {}) {
  if (!path) throw new InputError("No model given. Download a whisper.cpp model (see README) and pass --model <file>, or set LOCAL_VOICE_MODEL.");
  let fh;
  try {
    fh = await open(path, "r");
  } catch (e) {
    throw new InputError(e.code === "ENOENT" ? `Model file not found: ${path}` : `Cannot open the model ${path} (${e.code ?? e.message})`);
  }
  try {
    const head = Buffer.alloc(4);
    await fh.read(head, 0, 4, 0);
    if (head.toString("latin1") !== MODEL_MAGIC) {
      throw new InputError(`${path} is not a whisper.cpp model. Use a ggml-*.bin file from huggingface.co/ggerganov/whisper.cpp.`);
    }
  } finally {
    await fh.close();
  }
  if (platform === "win32" && hasNonAscii(path)) {
    throw new InputError(`whisper.cpp cannot open a model whose path has letters outside A-Z on Windows: ${path}. Move it to a plain folder such as C:\\whisper\\models.`);
  }
  return path;
}

/** Check and fill in the settings for whisper-cli. */
export function cliSettings({ lang = "auto", threads, prompt, timeoutMs = 3 * 60 * 60 * 1000 } = {}) {
  if (!LANG_RE.test(lang)) throw new InputError("--lang must be a language code such as ar or en, or auto");
  if (threads !== undefined) {
    const t = Number(threads);
    if (!Number.isInteger(t) || t < 1 || t > 256) throw new InputError("--threads must be a whole number from 1 to 256");
  }
  if (prompt !== undefined && (typeof prompt !== "string" || prompt.length > 1000)) throw new InputError("--prompt must be text of at most 1000 characters");
  return { lang, threads, prompt, timeoutMs };
}

/** Segments from whisper-cli's JSON output (-oj). Times in seconds. */
export function parseCliJson(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new EngineError("whisper-cli wrote a JSON file that cannot be read");
  }
  const list = Array.isArray(data.transcription) ? data.transcription : [];
  const segments = list.map((s) => ({
    start: Number(s.offsets?.from ?? 0) / 1000,
    end: Number(s.offsets?.to ?? 0) / 1000,
    text: String(s.text ?? ""),
  }));
  return { language: data.result?.language ?? data.params?.language ?? null, segments };
}

/**
 * Transcribe one audio file with whisper-cli. `audio` comes from inspectAudio (or a converted WAV).
 * Returns { language, segments }.
 */
export async function transcribeCli(whisper, model, audio, settings = {}) {
  const s = cliSettings(settings);
  const env = settings.env ?? process.env;
  return withTemp(async (dir) => {
    const input = join(dir, `input.${audio.format}`);
    await copyFile(audio.path, input);
    const outBase = join(dir, "out");
    const args = ["-m", model, "-f", input, "-l", s.lang, "-oj", "-of", outBase, "-np"];
    if (s.threads) args.push("-t", String(s.threads));
    if (s.prompt) args.push("--prompt", s.prompt);
    const r = await run(whisper.command, args, { timeoutMs: s.timeoutMs });
    if (r.code !== 0) {
      const detail = errorDetail(r.stderr);
      throw new EngineError(`whisper-cli could not transcribe ${audio.path} (exit code ${r.code}).${detail ? ` ${detail}` : ""}`);
    }
    let raw;
    try {
      raw = await readFile(`${outBase}.json`, "utf8");
    } catch {
      throw new EngineError("whisper-cli finished but wrote no JSON file. Is it a recent whisper.cpp (1.7 or newer)?");
    }
    return parseCliJson(raw);
  }, { env });
}
