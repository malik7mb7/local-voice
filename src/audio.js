// Audio files: what kind of file it is (by its first bytes, not its name), and small WAV helpers.

import { open, stat } from "node:fs/promises";
import { InputError } from "./errors.js";

export const MAX_BYTES = 2 * 1024 * 1024 * 1024;
/** Formats whisper.cpp reads by itself. */
export const DIRECT_FORMATS = Object.freeze(["wav", "mp3", "flac", "ogg"]);
/** Formats that need ffmpeg first. */
export const FFMPEG_FORMATS = Object.freeze(["mp4", "webm", "aac", "amr", "3gp", "opus"]);

/** The format of a file from its first bytes: one of DIRECT_FORMATS, FFMPEG_FORMATS, or null. */
export function sniffFormat(head) {
  const b = Buffer.from(head);
  const ascii = (from, to) => b.subarray(from, to).toString("latin1");
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  if (b.length >= 4 && ascii(0, 4) === "fLaC") return "flac";
  // whisper.cpp decodes Ogg Vorbis only. Ogg Opus (WhatsApp and Telegram voice notes) has "OpusHead"
  // in its first page, at byte 28, and goes through ffmpeg.
  if (b.length >= 4 && ascii(0, 4) === "OggS") return b.length >= 36 && ascii(28, 36) === "OpusHead" ? "opus" : "ogg";
  if (b.length >= 3 && ascii(0, 3) === "ID3") return "mp3";
  // An MPEG audio frame starts with 11 set bits; layer bits 01 (layer III) or 10 (layer II) mean MP3/MP2.
  // ADTS (raw AAC) starts with 12 set bits and layer bits 00.
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) {
    const layer = b[1] & 0x06;
    if (layer === 0x02 || layer === 0x04) return "mp3";
    if (layer === 0 && (b[1] & 0xf0) === 0xf0) return "aac";
    return null;
  }
  if (b.length >= 12 && ascii(4, 8) === "ftyp") return ascii(8, 11) === "3gp" ? "3gp" : "mp4";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (b.length >= 6 && ascii(0, 6) === "#!AMR\n") return "amr";
  if (b.length >= 9 && ascii(0, 9) === "#!AMR-WB\n") return "amr";
  return null;
}

/** Check one audio file. Returns { path, format, size, needsFfmpeg, wav } (wav: details for WAV files). */
export async function inspectAudio(path) {
  let info;
  try {
    info = await stat(path);
  } catch (e) {
    throw new InputError(e.code === "ENOENT" ? `File not found: ${path}` : `Cannot open ${path} (${e.code ?? e.message})`);
  }
  if (!info.isFile()) throw new InputError(`Not a file: ${path}`);
  if (info.size === 0) throw new InputError(`The file is empty: ${path}`);
  if (info.size > MAX_BYTES) throw new InputError(`The file is larger than 2 GB: ${path}. Split the recording first.`);
  const fh = await open(path, "r");
  let head;
  try {
    const buf = Buffer.alloc(Math.min(info.size, 4096));
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    head = buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
  const format = sniffFormat(head);
  if (!format) {
    throw new InputError(`${path} is not a supported audio file. Use WAV, MP3, FLAC or Ogg Vorbis (or M4A, MP4, WebM, AAC, AMR, 3GP or Ogg Opus with ffmpeg installed).`);
  }
  return { path, format, size: info.size, needsFfmpeg: !DIRECT_FORMATS.includes(format), wav: format === "wav" ? wavInfo(head) : null };
}

/** Read the format chunk of a WAV header. Returns { sampleRate, channels, bits, encoding } or null. */
export function wavInfo(buf) {
  const b = Buffer.from(buf);
  let p = 12;
  while (p + 8 <= b.length) {
    const id = b.subarray(p, p + 4).toString("latin1");
    const size = b.readUInt32LE(p + 4);
    if (id === "fmt " && p + 8 + 16 <= b.length) {
      const tag = b.readUInt16LE(p + 8);
      return {
        encoding: tag === 1 ? "pcm" : tag === 3 ? "float" : tag === 0xfffe ? "extensible" : `format ${tag}`,
        channels: b.readUInt16LE(p + 10),
        sampleRate: b.readUInt32LE(p + 12),
        bits: b.readUInt16LE(p + 22),
      };
    }
    p += 8 + size + (size % 2);
  }
  return null;
}

/** A 16-bit PCM mono WAV file from samples in the range -1..1. */
export function encodeWav(samples, sampleRate = 16000) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "latin1");
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8, "latin1");
  h.write("fmt ", 12, "latin1");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "latin1");
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Samples (-1..1, first channel) and sample rate of a 16-bit PCM WAV file. */
export function decodeWav(buf) {
  const b = Buffer.from(buf);
  if (sniffFormat(b) !== "wav") throw new InputError("Not a WAV file");
  const fmt = wavInfo(b);
  if (!fmt || fmt.encoding !== "pcm" || fmt.bits !== 16) throw new InputError("Only 16-bit PCM WAV files can be decoded here");
  let p = 12;
  while (p + 8 <= b.length) {
    const id = b.subarray(p, p + 4).toString("latin1");
    const size = b.readUInt32LE(p + 4);
    if (id === "data") {
      const end = Math.min(b.length, p + 8 + size);
      const frame = fmt.channels * 2;
      const n = Math.floor((end - p - 8) / frame);
      const samples = new Float64Array(n);
      for (let i = 0; i < n; i++) samples[i] = b.readInt16LE(p + 8 + i * frame) / 32768;
      return { samples, sampleRate: fmt.sampleRate };
    }
    p += 8 + size + (size % 2);
  }
  throw new InputError("The WAV file has no data chunk");
}

/** Resample by linear interpolation (good enough for speech going to 16 kHz). */
export function resample(samples, from, to) {
  if (from === to) return Float64Array.from(samples);
  const n = Math.max(1, Math.floor((samples.length * to) / from));
  const out = new Float64Array(n);
  const ratio = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const j = Math.floor(x);
    const f = x - j;
    const a = samples[Math.min(j, samples.length - 1)];
    const c = samples[Math.min(j + 1, samples.length - 1)];
    out[i] = a + (c - a) * f;
  }
  return out;
}
