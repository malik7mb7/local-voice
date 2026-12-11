// whisper.cpp server engine: sends the audio to a whisper-server running on this machine
// (whisper-server --host 127.0.0.1 --port 8080 -m model.bin). Only loopback addresses are allowed,
// redirects are refused and an environment proxy is refused, so a recording cannot leave the computer.

import { openAsBlob } from "node:fs";
import { assertLocal } from "../net.js";
import { EngineError, InputError, LocalOnlyError } from "../errors.js";

export const DEFAULT_SERVER_URL = "http://127.0.0.1:8080";
const LANG_RE = /^(auto|[a-z]{2,3})$/;

/** Check the settings before anything is read or sent. */
export function serverSettings({ url = DEFAULT_SERVER_URL, lang = "auto", prompt, timeoutMs = 3 * 60 * 60 * 1000, env, execArgv } = {}) {
  assertLocal(url, { env, execArgv });
  if (!LANG_RE.test(lang)) throw new InputError("--lang must be a language code such as ar or en, or auto");
  if (prompt !== undefined && (typeof prompt !== "string" || prompt.length > 1000)) throw new InputError("--prompt must be text of at most 1000 characters");
  return { url, lang, prompt, timeoutMs };
}

function endpoint(base, path) {
  const u = new URL(base);
  u.pathname = u.pathname.replace(/\/+$/, "") + path;
  u.search = "";
  u.hash = "";
  return u.toString();
}

const MIME = { wav: "audio/wav", mp3: "audio/mpeg", flac: "audio/flac", ogg: "audio/ogg" };

/** Segments from the server's verbose_json answer. Times in seconds. */
export function parseVerboseJson(data) {
  if (!data || typeof data !== "object") throw new EngineError("whisper-server sent an empty answer");
  if (data.error) throw new EngineError(`whisper-server: ${String(data.error).slice(0, 300)}`);
  let segments;
  if (Array.isArray(data.segments)) {
    segments = data.segments.map((s) => ({ start: Number(s.start ?? 0), end: Number(s.end ?? 0), text: String(s.text ?? "") }));
  } else if (typeof data.text === "string") {
    segments = [{ start: 0, end: Number(data.duration ?? 0), text: data.text }];
  } else {
    throw new EngineError("whisper-server sent no text");
  }
  return { language: data.language ?? null, segments };
}

/** Transcribe one audio file through whisper-server's /inference route. Returns { language, segments }. */
export async function transcribeServer(audio, settings = {}) {
  const s = serverSettings(settings);
  if (!MIME[audio.format]) throw new InputError(`${audio.format.toUpperCase()} must be converted first; whisper-server reads WAV, MP3, FLAC and OGG.`);
  const where = endpoint(s.url, "/inference");
  const form = new FormData();
  // openAsBlob reads the file while it is sent, so a long recording is not held in memory.
  form.append("file", await openAsBlob(audio.path, { type: MIME[audio.format] }), `audio.${audio.format}`);
  form.append("response_format", "verbose_json");
  form.append("language", s.lang);
  form.append("temperature", "0.0");
  if (s.prompt) form.append("prompt", s.prompt);
  let res;
  try {
    // redirect: "error" so that a server cannot forward the recording to another host.
    res = await fetch(where, { method: "POST", body: form, redirect: "error", signal: AbortSignal.timeout(s.timeoutMs) });
  } catch (e) {
    if (e.name === "TimeoutError") throw new EngineError(`No answer from ${where} within ${Math.round(s.timeoutMs / 1000)} s`);
    if (/redirect/i.test(String(e.cause?.message ?? ""))) throw new LocalOnlyError(`${where} answered with a redirect. Redirects are refused, so the recording cannot be forwarded to another address.`);
    throw new EngineError(`Cannot reach ${where} (${e.cause?.code ?? e.cause?.message ?? e.message}). Is whisper-server running?`);
  }
  const raw = await res.text();
  if (!res.ok) throw new EngineError(`${where} answered ${res.status}${raw ? `: ${raw.slice(0, 200)}` : ""}`);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new EngineError(`${where} sent a reply that is not JSON`);
  }
  return parseVerboseJson(data);
}

/** For doctor: is a whisper-server answering at this address? Returns true or throws. */
export async function pingServer(settings = {}) {
  const s = serverSettings(settings);
  const where = endpoint(s.url, "/");
  try {
    const res = await fetch(where, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    await res.arrayBuffer();
    return { url: s.url, status: res.status };
  } catch (e) {
    throw new EngineError(`Cannot reach ${where} (${e.cause?.code ?? e.cause?.message ?? e.message}). Start it with: whisper-server -m <model> --host 127.0.0.1 --port 8080`);
  }
}
