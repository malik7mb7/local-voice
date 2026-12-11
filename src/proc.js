// Running local programs (whisper-cli, piper, ffmpeg) without a shell, and temporary folders that are
// always removed, also when the user presses Ctrl+C.

import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdir, rm, stat, access } from "node:fs/promises";
import { constants } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, isAbsolute, delimiter } from "node:path";
import { EngineError, InputError } from "./errors.js";

const children = new Set();
const tempDirs = new Set();
const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129, SIGBREAK: 149 };
const ICACLS = "C:\\Windows\\System32\\icacls.exe";
const handlers = new Map();

/**
 * Run a program without a shell. `command` is an array: [file, ...fixed arguments].
 * Resolves { code, stdout, stderr }. Output is capped so a chatty program cannot fill the memory.
 */
export function run(command, args, { timeoutMs = 120_000, env, maxOutput = 8 * 1024 * 1024 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const [file, ...pre] = command;
    let child;
    try {
      child = spawn(file, [...pre, ...args], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: env ?? process.env });
    } catch (e) {
      reject(e);
      return;
    }
    children.add(child);
    const out = [];
    const err = [];
    let outSize = 0;
    let errSize = 0;
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      if (outSize < maxOutput) out.push(d);
      outSize += d.length;
    });
    child.stderr.on("data", (d) => {
      if (errSize < maxOutput) err.push(d);
      errSize += d.length;
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      children.delete(child);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      children.delete(child);
      if (killed) return reject(new EngineError(`${file} did not finish within ${Math.round(timeoutMs / 1000)} s. Use --timeout for long recordings.`));
      resolvePromise({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    });
  });
}

/**
 * Turn a program name into the command to run. A value with a folder in it (a path the user gave) is used
 * as it is. A bare name, such as "whisper-cli", is looked up only in the absolute folders listed in PATH,
 * never in the current folder: on Windows, starting a bare name would also run a program of that name
 * placed in the current folder. Returns the full path, or null when the name is not found.
 */
export async function resolveProgram(name, { env = process.env, platform = process.platform } = {}) {
  const value = String(name ?? "");
  if (!value) return null;
  if (/[\\/]/.test(value)) return value;
  const pathVar = env.PATH ?? env.Path ?? Object.entries(env).find(([k]) => k.toUpperCase() === "PATH")?.[1] ?? "";
  const sep = platform === "win32" ? ";" : delimiter;
  const join2 = platform === "win32" ? (d, f) => `${d.replace(/[\\/]+$/, "")}\\${f}` : (d, f) => join(d, f);
  const absolute = (d) => (platform === "win32" ? /^(?:[A-Za-z]:[\\/]|\\\\)/.test(d) : isAbsolute(d));
  // spawn() without a shell can start .exe and .com files on Windows, not .cmd or .bat scripts.
  const names = platform === "win32" ? (/\.(exe|com)$/i.test(value) ? [value] : [`${value}.exe`, `${value}.com`]) : [value];
  for (const raw of pathVar.split(sep)) {
    const dir = raw.trim().replace(/^"(.*)"$/, "$1");
    if (!dir || !absolute(dir)) continue;
    for (const n of names) {
      const full = join2(dir, n);
      const info = await stat(full).catch(() => null);
      if (!info?.isFile()) continue;
      if (platform !== "win32" && !(await access(full, constants.X_OK).then(() => true, () => false))) continue;
      return full;
    }
  }
  return null;
}

/**
 * The commands to try for a program: a test command, or the given path, or the environment variable and
 * then the bare name, each resolved with resolveProgram. Names that are not found are left out.
 */
export async function programCandidates({ command, path, envValue, name, env = process.env }) {
  if (command) return [command];
  const wanted = path ? [path] : [...(envValue ? [envValue] : []), name];
  const out = [];
  for (const w of wanted) {
    const full = await resolveProgram(w, { env });
    if (full) out.push([full]);
  }
  return out;
}

/** True when the path has letters outside plain ASCII. whisper-cli on Windows cannot open such paths. */
export function hasNonAscii(path) {
  return /[^\x20-\x7E]/.test(String(path));
}

/** Stop running child programs and remove temporary folders. Used on Ctrl+C and kill. */
export function cleanupNow() {
  for (const c of children) {
    try {
      c.kill();
    } catch {
      // already gone
    }
  }
  for (const d of tempDirs) {
    try {
      rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // a file may still be locked; nothing more can be done while exiting
    }
  }
  tempDirs.clear();
}

function watchSignals(on) {
  if (on && !handlers.size) {
    for (const [sig, code] of Object.entries(SIGNALS)) {
      const h = () => {
        cleanupNow();
        process.exit(code);
      };
      handlers.set(sig, h);
      process.once(sig, h);
    }
  } else if (!on && handlers.size) {
    for (const [sig, h] of handlers) process.removeListener(sig, h);
    handlers.clear();
  }
}

/**
 * The folder for temporary copies. whisper-cli on Windows cannot open a path with letters outside ASCII
 * (for example an Arabic user name), so such a folder is refused with a way out: LOCAL_VOICE_TEMP.
 */
export function tempRoot(env = process.env, base = tmpdir(), platform = process.platform) {
  const root = env.LOCAL_VOICE_TEMP || base;
  if (platform === "win32" && hasNonAscii(root)) {
    throw new InputError(
      `The temporary folder ${env.LOCAL_VOICE_TEMP ? "set in LOCAL_VOICE_TEMP" : "of this account"} has letters outside A-Z in its path, and whisper.cpp cannot open such paths on Windows. Set LOCAL_VOICE_TEMP to a folder with a plain path that only you can open (see README).`,
    );
  }
  return root;
}

let active = 0;

/** Run fn(dir) with a new private temporary folder, removed afterwards whatever happens. */
export async function withTemp(fn, { env = process.env } = {}) {
  const root = tempRoot(env);
  active += 1;
  watchSignals(true);
  const dir = join(root, `local-voice-${randomBytes(8).toString("hex")}`);
  tempDirs.add(dir);
  let made = false;
  try {
    await mkdir(dir, { mode: 0o700 });
    made = true;
    // On Windows the mode above does nothing, and a folder such as C:\voice-temp lets every local user
    // read new files. In a folder chosen with LOCAL_VOICE_TEMP, limit the new folder to its owner.
    if (process.platform === "win32" && env.LOCAL_VOICE_TEMP) await ownerOnly(dir);
    return await fn(dir);
  } finally {
    // A folder that was there before (mkdir failed) is not ours and is left alone.
    if (made) await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    tempDirs.delete(dir);
    active -= 1;
    if (!active) watchSignals(false);
  }
}

/**
 * Windows: remove inherited rights from `dir` and give full control to its owner only (OWNER RIGHTS, S-1-3-4),
 * with icacls from its fixed System32 path. Throws when that fails, so no recording is copied into a folder
 * that others can read.
 */
export async function ownerOnly(dir, { icacls = ICACLS } = {}) {
  let r;
  try {
    r = await run([icacls], [dir, "/inheritance:r", "/grant:r", "*S-1-3-4:(OI)(CI)F"], { timeoutMs: 30_000 });
  } catch (e) {
    throw new EngineError(`Could not limit the temporary folder ${dir} to your account (${e.code ?? e.message}).`);
  }
  if (r.code !== 0) throw new EngineError(`Could not limit the temporary folder ${dir} to your account: icacls exit code ${r.code}. ${errorDetail(r.stderr || r.stdout)}`.trim());
}

/** The first line of a program's error output that explains the failure, for messages. */
export function errorDetail(stderr) {
  return String(stderr)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /error|failed|cannot|could not|not found|invalid|unknown/i.test(l))
    .slice(0, 2)
    .join(" ")
    .slice(0, 300);
}
