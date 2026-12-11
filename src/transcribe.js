// Transcription: pick the engine, convert the audio if needed, clean the result, build the transcript.

import { basename } from "node:path";
import { inspectAudio } from "./audio.js";
import { findWhisper, checkModel, cliSettings, transcribeCli } from "./engines/whisper-cli.js";
import { serverSettings, transcribeServer, DEFAULT_SERVER_URL } from "./engines/whisper-server.js";
import { findFfmpeg, convertToWav } from "./engines/ffmpeg.js";
import { cleanSegments } from "./clean.js";
import { withTemp } from "./proc.js";
import { InputError, EngineError } from "./errors.js";

export const ENGINES = Object.freeze(["whisper-cli", "whisper-server"]);
export const TRANSCRIPT_VERSION = 1;

/**
 * Make an engine from options. Everything is checked here, before any audio is read:
 * whisper-cli needs the program and a model file; whisper-server needs a loopback URL and no proxy.
 * Options: engine, whisper (path), whisperCommand (array, for tests), model, url, lang, threads, prompt,
 * timeoutMs, ffmpeg (path), ffmpegCommand (array), env.
 */
export async function createEngine(options = {}) {
  const env = options.env ?? process.env;
  const name = options.engine ?? "whisper-cli";
  if (!ENGINES.includes(name)) throw new InputError(`Unknown engine: ${name}. Use ${ENGINES.join(" or ")}`);
  const ffmpegOpts = { path: options.ffmpeg, command: options.ffmpegCommand, env };
  if (name === "whisper-server") {
    if (options.threads !== undefined) throw new InputError("--threads is for whisper-cli; set the threads when you start whisper-server (-t).");
    const settings = serverSettings({ url: options.url ?? DEFAULT_SERVER_URL, lang: options.lang, prompt: options.prompt, timeoutMs: options.timeoutMs, env });
    return {
      name,
      model: null,
      describe: `whisper-server at ${settings.url}`,
      run: (audio) => transcribeServer(audio, { ...settings, env }),
      timeoutMs: settings.timeoutMs,
      ffmpegOpts,
    };
  }
  const settings = cliSettings({ lang: options.lang, threads: options.threads, prompt: options.prompt, timeoutMs: options.timeoutMs });
  const model = await checkModel(options.model ?? env.LOCAL_VOICE_MODEL);
  const whisper = await findWhisper({ path: options.whisper, command: options.whisperCommand, env });
  return {
    name,
    model: basename(model),
    version: whisper.version,
    describe: `whisper.cpp ${whisper.version}, model ${basename(model)}`,
    run: (audio) => transcribeCli(whisper, model, audio, { ...settings, env }),
    timeoutMs: settings.timeoutMs,
    ffmpegOpts,
  };
}

/**
 * Transcribe one file. Returns the transcript:
 * { version, file, engine, model, language, segments: [{ start, end, text }], text, notes }.
 * Clean options: digits, normalize, collapse.
 */
export async function transcribeFile(engine, path, clean = {}) {
  const audio = await inspectAudio(path);
  let raw;
  if (audio.needsFfmpeg) {
    const ffmpeg = await findFfmpeg(engine.ffmpegOpts);
    if (!ffmpeg) {
      throw new InputError(`${path} is ${audio.format.toUpperCase()}, which needs ffmpeg to convert it. Install ffmpeg, or save the recording as WAV, MP3, FLAC or Ogg Vorbis.`);
    }
    raw = await withTemp(async (dir) => engine.run(await convertToWav(ffmpeg, audio, dir, { timeoutMs: engine.timeoutMs })), { env: engine.ffmpegOpts.env });
  } else {
    raw = await engine.run(audio);
  }
  const { segments, notes } = cleanSegments(engineSegments(raw.segments), clean);
  return {
    version: TRANSCRIPT_VERSION,
    file: basename(path),
    engine: engine.name,
    model: engine.model,
    language: raw.language,
    segments,
    text: segments.map((s) => s.text).join("\n"),
    notes,
  };
}

/** Check the segments an engine returned: each needs finite, non-negative start and end times. */
export function engineSegments(list) {
  if (!Array.isArray(list)) throw new EngineError("The engine returned no list of segments");
  return list.map((s, i) => {
    const start = Number(s?.start);
    const end = Number(s?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < 0) {
      throw new EngineError(`The engine returned segment ${i + 1} without valid start and end times`);
    }
    return { start, end, text: String(s?.text ?? "") };
  });
}

/** Check that a value read from a JSON file is a transcript made by this tool. Returns its segments. */
export function segmentsOf(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.segments)) {
    throw new InputError("This JSON file is not a local-voice transcript (no segments). Make one with: local-voice transcribe <audio> --format json");
  }
  return data.segments.map((s, i) => {
    const start = Number(s?.start);
    const end = Number(s?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < 0) throw new InputError(`Segment ${i + 1} has no valid start and end times`);
    return { start, end, text: String(s?.text ?? "") };
  });
}
