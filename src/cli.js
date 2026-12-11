// Command line interface. main() takes the arguments and the streams, so tests can run it in-process.

import { parseArgs } from "node:util";
import { readFile, writeFile, stat, mkdir } from "node:fs/promises";
import { join, basename, extname, resolve } from "node:path";
import { createEngine, transcribeFile, segmentsOf, ENGINES } from "./transcribe.js";
import { cleanText, DIGIT_MODES } from "./clean.js";
import { toSrt, toVtt, RTL_MODES } from "./subtitles.js";
import { runBench, formatBench } from "./bench.js";
import { findPiper, speak, checkVoice } from "./speak.js";
import { findWhisper, checkModel } from "./engines/whisper-cli.js";
import { pingServer, DEFAULT_SERVER_URL } from "./engines/whisper-server.js";
import { findFfmpeg } from "./engines/ffmpeg.js";
import { tempRoot } from "./proc.js";
import { InputError, EngineError } from "./errors.js";

export const VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
export const FORMATS = Object.freeze(["text", "json", "srt", "vtt"]);
const EXT = { text: ".txt", json: ".json", srt: ".srt", vtt: ".vtt" };

const HELP = `local-voice ${VERSION}: speech to text on this machine, for Arabic and English.

Usage:
  local-voice transcribe <audio...> [options]   Transcribe recordings (text, json, srt or vtt)
  local-voice subtitles <transcript.json>       Make SRT or VTT again from a JSON transcript
  local-voice clean [file]                      Clean Arabic text from a file or standard input (-)
  local-voice speak <text> --voice <v> --out <wav>   Read text aloud into a WAV file with Piper
  local-voice bench <folder> [options]          Measure accuracy on recordings with name.gt.txt files
  local-voice doctor [options]                  Check that the engine and model are ready

Engine options:
  --engine <name>       whisper-cli (default: runs whisper.cpp on this machine) or
                        whisper-server (a whisper.cpp server on this machine)
  --whisper <path>      Full path to whisper-cli
  --model <file>        whisper.cpp model, such as ggml-large-v3-turbo-q5_0.bin
  --url <url>           whisper-server address on this machine (default ${DEFAULT_SERVER_URL})
  --lang <code>         Spoken language: ar, en, ... or auto (default auto)
  --threads <n>         CPU threads for whisper-cli
  --prompt <text>       Words to expect, such as names and terms (helps spelling)
  --timeout <seconds>   Time limit for each recording (default 10800; speak: 600)
  --ffmpeg <path>       Full path to ffmpeg, for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus files

Text options:
  --digits <mode>       keep (default), latin (0-9) or arabic (٠-٩)
  --normalize           Search form: no diacritics or tatweel, one form of alef and yaa
  --keep-repeats        Do not remove phrases that Whisper repeats in a loop

Output options:
  --format <f>          transcribe: text (default), json, srt or vtt
                        subtitles: srt (default) or vtt
  --out <file>          Write to a file instead of the screen (one input only)
  --out-dir <folder>    transcribe: write <name>.<ext> for each input into this folder
  --force               Replace output files that exist
  --max-chars <n>       Subtitles: longest line (default 42)
  --max-lines <n>       Subtitles: lines per caption (default 2)
  --rtl <mode>          Subtitles: right-to-left mark at the start of Arabic lines:
                        auto (default: only where the first letter of a line is Latin),
                        always or never
  --json                bench and doctor: print JSON

Speak options:
  --voice <file.onnx>   Piper voice, such as ar_JO-kareem-medium.onnx
  --piper <path>        Full path to the piper program
  --file <file>         Read the text from a UTF-8 file instead of the command line
  --speed <n>           Piper length scale: 1 normal, 0.8 faster, 1.2 slower
  --pause <seconds>     Silence after each sentence

  -h, --help            Show this help
  -v, --version         Show the version

Environment variables:
  LOCAL_VOICE_WHISPER   Full path to whisper-cli (same as --whisper)
  LOCAL_VOICE_MODEL     Model file (same as --model)
  LOCAL_VOICE_FFMPEG    Full path to ffmpeg
  LOCAL_VOICE_PIPER     Full path to piper
  LOCAL_VOICE_VOICE     Piper voice file
  LOCAL_VOICE_TEMP      Folder for temporary copies (Windows: needed when the temp path is not plain A-Z)

Audio is never sent anywhere except a whisper-server on this machine. Nothing is downloaded.
`;

const OPTIONS = {
  engine: { type: "string" },
  whisper: { type: "string" },
  model: { type: "string" },
  url: { type: "string" },
  lang: { type: "string" },
  threads: { type: "string" },
  prompt: { type: "string" },
  timeout: { type: "string" },
  ffmpeg: { type: "string" },
  digits: { type: "string" },
  normalize: { type: "boolean" },
  "keep-repeats": { type: "boolean" },
  format: { type: "string" },
  out: { type: "string" },
  "out-dir": { type: "string" },
  force: { type: "boolean" },
  "max-chars": { type: "string" },
  "max-lines": { type: "string" },
  rtl: { type: "string" },
  json: { type: "boolean" },
  voice: { type: "string" },
  piper: { type: "string" },
  file: { type: "string" },
  speed: { type: "string" },
  pause: { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
};

const COMMAND_OPTIONS = {
  transcribe: ["engine", "whisper", "model", "url", "lang", "threads", "prompt", "timeout", "ffmpeg", "digits", "normalize", "keep-repeats", "format", "out", "out-dir", "force", "max-chars", "max-lines", "rtl"],
  subtitles: ["format", "out", "force", "max-chars", "max-lines", "rtl"],
  clean: ["digits", "normalize", "keep-repeats", "out", "force"],
  speak: ["voice", "piper", "file", "speed", "pause", "out", "force", "timeout"],
  bench: ["engine", "whisper", "model", "url", "lang", "threads", "prompt", "timeout", "ffmpeg", "digits", "normalize", "keep-repeats", "json"],
  doctor: ["engine", "whisper", "model", "url", "ffmpeg", "piper", "voice", "json"],
};

function wholeNumber(value, name, lo, hi) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(String(value)) || n < lo || n > hi) throw new InputError(`${name} must be a whole number from ${lo} to ${hi}`);
  return n;
}

function cleanOptions(v) {
  const digits = v.digits ?? "keep";
  if (!DIGIT_MODES.includes(digits)) throw new InputError(`--digits must be one of ${DIGIT_MODES.join(", ")}`);
  return { digits, normalize: Boolean(v.normalize), collapse: !v["keep-repeats"] };
}

function subtitleOptions(v) {
  const rtl = v.rtl ?? "auto";
  if (!RTL_MODES.includes(rtl)) throw new InputError(`--rtl must be one of ${RTL_MODES.join(", ")}`);
  return { maxChars: wholeNumber(v["max-chars"], "--max-chars", 10, 200) ?? 42, maxLines: wholeNumber(v["max-lines"], "--max-lines", 1, 4) ?? 2, rtl };
}

function engineOptions(v, io) {
  const timeout = wholeNumber(v.timeout, "--timeout", 1, 7 * 24 * 3600);
  return {
    engine: v.engine,
    whisper: v.whisper,
    whisperCommand: v.whisper ? undefined : io.whisperCommand,
    model: v.model,
    url: v.url,
    lang: v.lang,
    threads: v.threads,
    prompt: v.prompt,
    timeoutMs: timeout ? timeout * 1000 : undefined,
    ffmpeg: v.ffmpeg,
    ffmpegCommand: v.ffmpeg ? undefined : io.ffmpegCommand,
    env: io.env,
  };
}

/** The transcript in one output format. */
export function render(transcript, format, subs) {
  if (format === "json") return `${JSON.stringify(transcript, null, 2)}\n`;
  if (format === "srt") return toSrt(transcript.segments, subs);
  if (format === "vtt") return toVtt(transcript.segments, subs);
  return transcript.text ? `${transcript.text}\n` : "";
}

async function exists(path) {
  return Boolean(await stat(path).catch(() => null));
}

/**
 * True when two paths name the same file: the same full path (without regard to case on Windows and macOS,
 * whose file systems usually ignore it), or, when both exist, the same device and file number.
 */
export async function sameFile(a, b, platform = process.platform) {
  const fold = (p) => (platform === "win32" || platform === "darwin" ? resolve(p).toLowerCase() : resolve(p));
  if (fold(a) === fold(b)) return true;
  const [x, y] = await Promise.all([stat(a, { bigint: true }).catch(() => null), stat(b, { bigint: true }).catch(() => null)]);
  return Boolean(x && y && x.ino !== 0n && x.dev === y.dev && x.ino === y.ino);
}

async function isInput(path, inputs) {
  for (const i of inputs) if (await sameFile(i, path)) return true;
  return false;
}

async function writeOut(path, content, { force, inputs = [] }) {
  const full = resolve(path);
  if (await isInput(full, inputs)) throw new InputError(`The output ${path} is also an input; choose another name`);
  if (!force && (await exists(full))) throw new InputError(`${path} exists. Use --force to replace it.`);
  await writeFile(full, content, "utf8");
}

async function readStdin(stdin) {
  const chunks = [];
  for await (const c of stdin) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString("utf8");
}

async function cmdTranscribe(files, v, io) {
  if (!files.length) throw new InputError("Give at least one audio file: local-voice transcribe <audio...>");
  const format = v.format ?? "text";
  if (!FORMATS.includes(format)) throw new InputError(`--format must be one of ${FORMATS.join(", ")}`);
  if (v.out && v["out-dir"]) throw new InputError("Use --out or --out-dir, not both");
  if (v.out && files.length > 1) throw new InputError("--out takes one input; use --out-dir for several files");
  const subs = subtitleOptions(v);
  const clean = cleanOptions(v);
  const engine = await createEngine(engineOptions(v, io));
  if (v["out-dir"]) await mkdir(v["out-dir"], { recursive: true });
  // Check every output name before the (slow) transcription starts.
  const targets = files.map((f) => (v.out ? v.out : v["out-dir"] ? join(v["out-dir"], `${basename(f, extname(f))}${EXT[format]}`) : null));
  const seen = new Set();
  for (const t of targets.filter(Boolean)) {
    const full = resolve(t);
    const key = process.platform === "win32" || process.platform === "darwin" ? full.toLowerCase() : full;
    if (seen.has(key)) throw new InputError(`Two inputs would write the same file ${t}; rename one of them`);
    seen.add(key);
    if (await isInput(full, files)) throw new InputError(`The output ${t} is also an input; choose another name`);
    if (!v.force && (await exists(full))) throw new InputError(`${t} exists. Use --force to replace it.`);
  }
  let failed = 0;
  for (let i = 0; i < files.length; i++) {
    let transcript;
    try {
      transcript = await transcribeFile(engine, files[i], clean);
    } catch (e) {
      if (files.length === 1 || !(e instanceof InputError || e instanceof EngineError)) throw e;
      io.stderr.write(`local-voice: ${files[i]}: ${e.message}\n`);
      failed++;
      continue;
    }
    for (const n of transcript.notes) io.stderr.write(`local-voice: ${files[i]}: ${n}\n`);
    const content = render(transcript, format, subs);
    if (targets[i]) {
      await writeOut(targets[i], content, { force: v.force, inputs: files });
      io.stderr.write(`local-voice: wrote ${targets[i]}\n`);
    } else {
      if (files.length > 1 && format === "text") io.stdout.write(`== ${files[i]} ==\n`);
      io.stdout.write(content);
    }
  }
  return failed ? 3 : 0;
}

async function cmdSubtitles(files, v, io) {
  if (files.length !== 1) throw new InputError("Give one JSON transcript: local-voice subtitles <transcript.json>");
  const format = v.format ?? "srt";
  if (format !== "srt" && format !== "vtt") throw new InputError("--format must be srt or vtt");
  let data;
  try {
    data = JSON.parse((await readFile(files[0], "utf8")).replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new InputError(e.code === "ENOENT" ? `File not found: ${files[0]}` : `${files[0]} is not a JSON file`);
  }
  const segments = segmentsOf(data);
  const content = format === "srt" ? toSrt(segments, subtitleOptions(v)) : toVtt(segments, subtitleOptions(v));
  if (v.out) {
    await writeOut(v.out, content, { force: v.force, inputs: files });
    io.stderr.write(`local-voice: wrote ${v.out}\n`);
  } else io.stdout.write(content);
  return 0;
}

async function cmdClean(files, v, io) {
  if (files.length > 1) throw new InputError("clean takes one file, or standard input");
  let text;
  if (files.length && files[0] !== "-") {
    try {
      text = await readFile(files[0], "utf8");
    } catch (e) {
      throw new InputError(e.code === "ENOENT" ? `File not found: ${files[0]}` : `Cannot read ${files[0]}`);
    }
  } else text = await readStdin(io.stdin);
  const { text: out, repeatsRemoved } = cleanText(text.replace(/^\uFEFF/, ""), cleanOptions(v));
  if (repeatsRemoved > 0) io.stderr.write(`Removed ${repeatsRemoved} repeated ${repeatsRemoved === 1 ? "phrase" : "phrases"}. Use --keep-repeats to keep them.\n`);
  if (v.out) await writeOut(v.out, `${out}\n`, { force: v.force, inputs: files });
  else io.stdout.write(out ? `${out}\n` : "");
  return 0;
}

async function cmdSpeak(words, v, io) {
  if (!v.out) throw new InputError("Give the WAV file to write: --out <file.wav>");
  if (!/\.wav$/i.test(v.out)) throw new InputError("--out must end in .wav");
  let text;
  if (v.file) {
    if (words.length) throw new InputError("Give the text or --file, not both");
    try {
      text = (await readFile(v.file, "utf8")).replace(/^\uFEFF/, "");
    } catch {
      throw new InputError(`Cannot read ${v.file}`);
    }
  } else text = words.join(" ");
  if (!text.trim()) throw new InputError('Give the text to speak: local-voice speak "..." --voice <v.onnx> --out <file.wav>');
  if (!v.force && (await exists(v.out))) throw new InputError(`${v.out} exists. Use --force to replace it.`);
  const voice = v.voice ?? io.env.LOCAL_VOICE_VOICE;
  const piper = await findPiper({ path: v.piper, command: v.piper ? undefined : io.piperCommand, env: io.env });
  const speed = v.speed === undefined ? undefined : Number(v.speed);
  const pause = v.pause === undefined ? undefined : Number(v.pause);
  if (v.speed !== undefined && !Number.isFinite(speed)) throw new InputError("--speed must be a number");
  if (v.pause !== undefined && !Number.isFinite(pause)) throw new InputError("--pause must be a number");
  const timeout = wholeNumber(v.timeout, "--timeout", 1, 24 * 3600);
  const r = await speak(piper, voice, text, v.out, { lengthScale: speed, sentenceSilence: pause, timeoutMs: timeout ? timeout * 1000 : undefined, env: io.env });
  io.stderr.write(`local-voice: wrote ${r.path} (${r.bytes} bytes)\n`);
  return 0;
}

async function cmdBench(args, v, io) {
  if (args.length !== 1) throw new InputError("Give one folder: local-voice bench <folder>");
  const engine = await createEngine(engineOptions(v, io));
  const result = await runBench(engine, args[0], cleanOptions(v), {
    onRow: (r) => {
      if (!v.json) io.stderr.write(`local-voice: ${r.id} done\n`);
    },
  });
  io.stdout.write(v.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatBench(result)}\n`);
  return 0;
}

async function cmdDoctor(args, v, io) {
  if (args.length) throw new InputError("doctor takes no files");
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  const engine = v.engine ?? "whisper-cli";
  if (!ENGINES.includes(engine)) throw new InputError(`Unknown engine: ${engine}. Use ${ENGINES.join(" or ")}`);
  try {
    const root = tempRoot(io.env);
    const info = await stat(root).catch(() => null);
    if (!info?.isDirectory()) add("temporary folder", false, `${root} does not exist. Create it or set LOCAL_VOICE_TEMP to a folder that exists.`);
    else add("temporary folder", true, root);
  } catch (e) {
    add("temporary folder", false, e.message);
  }
  if (engine === "whisper-cli") {
    try {
      const w = await findWhisper({ path: v.whisper, command: v.whisper ? undefined : io.whisperCommand, env: io.env });
      add("whisper-cli", true, `whisper.cpp ${w.version}`);
    } catch (e) {
      add("whisper-cli", false, e.message);
    }
    try {
      const m = await checkModel(v.model ?? io.env.LOCAL_VOICE_MODEL);
      const size = (await stat(m)).size;
      add("model", true, `${basename(m)} (${Math.round(size / 1024 / 1024)} MB)`);
    } catch (e) {
      add("model", false, e.message);
    }
  } else {
    try {
      const p = await pingServer({ url: v.url ?? DEFAULT_SERVER_URL, env: io.env });
      add("whisper-server", true, `${p.url} answered ${p.status}`);
    } catch (e) {
      add("whisper-server", false, e.message);
    }
  }
  const ff = await findFfmpeg({ path: v.ffmpeg, command: v.ffmpeg ? undefined : io.ffmpegCommand, env: io.env });
  checks.push({ name: "ffmpeg", ok: Boolean(ff), optional: true, detail: ff ? `ffmpeg ${ff.version}` : "not found (only needed for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus)" });
  try {
    const p = await findPiper({ path: v.piper, command: v.piper ? undefined : io.piperCommand, env: io.env });
    checks.push({ name: "piper", ok: true, optional: true, detail: `piper ${p.version}` });
  } catch {
    checks.push({ name: "piper", ok: false, optional: true, detail: "not found (only needed for speak)" });
  }
  // A voice given with --voice must be usable; one from LOCAL_VOICE_VOICE is reported but optional.
  const voice = v.voice ?? io.env.LOCAL_VOICE_VOICE;
  if (voice) {
    try {
      await checkVoice(voice);
      checks.push({ name: "voice", ok: true, optional: !v.voice, detail: basename(voice) });
    } catch (e) {
      checks.push({ name: "voice", ok: false, optional: !v.voice, detail: e.message });
    }
  }
  const ready = checks.every((c) => c.ok || c.optional);
  if (v.json) io.stdout.write(`${JSON.stringify({ engine, ready, checks }, null, 2)}\n`);
  else {
    for (const c of checks) io.stdout.write(`${c.ok ? "ok  " : c.optional ? "--  " : "FAIL"}  ${c.name}: ${c.detail}\n`);
    io.stdout.write(ready ? "Ready.\n" : "Not ready: fix the FAIL lines above.\n");
  }
  return ready ? 0 : 3;
}

const COMMANDS = { transcribe: cmdTranscribe, subtitles: cmdSubtitles, clean: cmdClean, speak: cmdSpeak, bench: cmdBench, doctor: cmdDoctor };

/** Run the command line. Returns the exit code: 0 ok, 1 unexpected error, 2 wrong input, 3 engine problem. */
export async function main(argv, io = {}) {
  io = { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin, env: process.env, ...io };
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    io.stderr.write(`local-voice: ${e.message}\nRun local-voice --help for the options.\n`);
    return 2;
  }
  const { values: v, positionals } = parsed;
  if (v.version) {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (v.help || !command) {
    io.stdout.write(HELP);
    return v.help ? 0 : 2;
  }
  const fn = COMMANDS[command];
  if (!fn) {
    io.stderr.write(`local-voice: unknown command "${command}". Run local-voice --help.\n`);
    return 2;
  }
  const allowed = new Set(COMMAND_OPTIONS[command]);
  const wrong = Object.keys(v).filter((k) => !allowed.has(k));
  if (wrong.length) {
    io.stderr.write(`local-voice: ${command} does not take ${wrong.map((k) => `--${k}`).join(", ")}\n`);
    return 2;
  }
  try {
    return await fn(rest, v, io);
  } catch (e) {
    io.stderr.write(`local-voice: ${e.message}\n`);
    if (e instanceof InputError || e instanceof RangeError) return 2;
    if (e instanceof EngineError) return 3;
    return 1;
  }
}
