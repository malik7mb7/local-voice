// Shared test helpers: fake recordings, fake programs, a fake model file and in-memory streams.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { encodeWav } from "../src/audio.js";

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
export const FAKE_WHISPER = [process.execPath, here("./fake-whisper.mjs")];
export const FAKE_PIPER = [process.execPath, here("./fake-piper.mjs")];
export const FAKE_FFMPEG = [process.execPath, here("./fake-ffmpeg.mjs")];

export function tempDir() {
  return mkdtempSync(join(tmpdir(), "local-voice-test-"));
}

/** A tiny real WAV (0.01 s of silence) followed by the text the fake engine will return. */
export function fakeAudio(dir, name, text, head = encodeWav(new Float64Array(160), 16000)) {
  const path = join(dir, name);
  writeFileSync(path, Buffer.concat([Buffer.from(head), Buffer.from(`TEXT:${text}`, "utf8")]));
  return path;
}

/** A file that starts like a whisper.cpp model. */
export function fakeModel(dir, name = "ggml-test.bin") {
  const path = join(dir, name);
  writeFileSync(path, Buffer.concat([Buffer.from("lmgg", "latin1"), Buffer.alloc(16)]));
  return path;
}

/** Streams for main(): collects stdout and stderr as strings. */
export function memoryIo({ stdin = "", env = {} } = {}) {
  const out = [];
  const err = [];
  return {
    stdout: { write: (s) => out.push(String(s)) },
    stderr: { write: (s) => err.push(String(s)) },
    stdin: Readable.from([Buffer.from(stdin, "utf8")]),
    env,
    whisperCommand: FAKE_WHISPER,
    piperCommand: FAKE_PIPER,
    ffmpegCommand: FAKE_FFMPEG,
    get out() {
      return out.join("");
    },
    get err() {
      return err.join("");
    },
  };
}
