// SRT and WebVTT subtitles from transcript segments, with right-to-left care for Arabic.
// WebVTT: https://www.w3.org/TR/webvtt1/ . SRT has no formal specification; we follow the common form.

import { hasArabic } from "./clean.js";

export const RTL_MODES = Object.freeze(["auto", "always", "never"]);
const RLM = "\u200F";
const STRONG_RTL = /[֐-ࣿיִ-﷿ﹰ-\uFEFF]/;
const STRONG_LTR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

/** 3723.5 -> "01:02:03,500" (SRT) or "01:02:03.500" (VTT). */
export function formatTime(seconds, sep = ",") {
  let ms = Math.max(0, Math.round(Number(seconds) * 1000));
  const h = Math.floor(ms / 3_600_000);
  ms -= h * 3_600_000;
  const m = Math.floor(ms / 60_000);
  ms -= m * 60_000;
  const s = Math.floor(ms / 1000);
  ms -= s * 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(ms, 3)}`;
}

/** The direction of the first strong letter: "rtl", "ltr" or null (only digits and marks). */
export function firstStrong(text) {
  for (const ch of String(text)) {
    if (STRONG_RTL.test(ch)) return "rtl";
    if (STRONG_LTR.test(ch)) return "ltr";
  }
  return null;
}

/**
 * Add a right-to-left mark at the start of an Arabic line when needed.
 * auto: only when the line has Arabic but its first letter is Latin, so a player would show it left to right.
 */
export function rtlLine(line, mode = "auto") {
  if (mode === "never" || !hasArabic(line)) return line;
  if (mode === "always" || firstStrong(line) !== "rtl") return RLM + line;
  return line;
}

/** Split text into lines of at most maxChars, at spaces. A single longer word stays whole. */
export function wrapWords(text, maxChars = 42) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if ([...cur].length + 1 + [...w].length <= maxChars) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Turn segments into cues of at most maxLines lines of maxChars. A long segment becomes several cues;
 * its time is shared out by the number of characters in each cue.
 */
export function toCues(segments, { maxChars = 42, maxLines = 2 } = {}) {
  if (!Number.isInteger(maxChars) || maxChars < 10 || maxChars > 200) throw new RangeError("max-chars must be a whole number from 10 to 200");
  if (!Number.isInteger(maxLines) || maxLines < 1 || maxLines > 4) throw new RangeError("max-lines must be a whole number from 1 to 4");
  for (const seg of segments) {
    if (!Number.isFinite(Number(seg.start)) || !Number.isFinite(Number(seg.end))) throw new RangeError("Every segment needs a start and end time in seconds");
  }
  const cues = [];
  for (const seg of segments) {
    const text = String(seg.text).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const lines = wrapWords(text, maxChars);
    const groups = [];
    for (let i = 0; i < lines.length; i += maxLines) groups.push(lines.slice(i, i + maxLines));
    const total = groups.reduce((a, g) => a + g.join(" ").length, 0) || 1;
    const start = Number(seg.start);
    const span = Math.max(0, Number(seg.end) - start);
    let t = start;
    groups.forEach((g, i) => {
      const end = i === groups.length - 1 ? start + span : t + (span * g.join(" ").length) / total;
      cues.push({ start: t, end, lines: g });
      t = end;
    });
  }
  // Times never go back, and a cue never ends before it starts (WebVTT requires this).
  // Compared in whole milliseconds, as written, so rounding cannot make a cue end where it starts.
  const ms = (x) => Math.max(0, Math.round(x * 1000));
  for (let i = 0; i < cues.length; i++) {
    let start = ms(cues[i].start);
    if (i > 0 && start < ms(cues[i - 1].start)) start = ms(cues[i - 1].start);
    let end = ms(cues[i].end);
    if (end <= start) end = start + 1;
    cues[i].start = start / 1000;
    cues[i].end = end / 1000;
  }
  return cues;
}

function safeLine(line) {
  // "-->" would end a cue's timing line in both formats; "--->" and longer runs too.
  return line.replace(/-{2,}>/g, "->");
}

/** SubRip text. `bom` adds a UTF-8 byte order mark so older players read Arabic correctly. */
export function toSrt(segments, { maxChars, maxLines, rtl = "auto", bom = true } = {}) {
  if (!RTL_MODES.includes(rtl)) throw new RangeError(`rtl must be one of ${RTL_MODES.join(", ")}`);
  const cues = toCues(segments, { maxChars, maxLines });
  const blocks = cues.map((c, i) => `${i + 1}\n${formatTime(c.start, ",")} --> ${formatTime(c.end, ",")}\n${c.lines.map((l) => rtlLine(safeLine(l), rtl)).join("\n")}\n`);
  return (bom ? "\uFEFF" : "") + blocks.join("\n");
}

/** WebVTT text: header, times with a dot, & < > escaped. */
export function toVtt(segments, { maxChars, maxLines, rtl = "auto" } = {}) {
  if (!RTL_MODES.includes(rtl)) throw new RangeError(`rtl must be one of ${RTL_MODES.join(", ")}`);
  const cues = toCues(segments, { maxChars, maxLines });
  const esc = (l) => safeLine(l).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const blocks = cues.map((c) => `${formatTime(c.start, ".")} --> ${formatTime(c.end, ".")}\n${c.lines.map((l) => rtlLine(esc(l), rtl)).join("\n")}\n`);
  return `WEBVTT\n\n${blocks.join("\n")}`;
}
