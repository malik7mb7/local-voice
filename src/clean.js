// Arabic post-processing for transcripts: invisible marks, spaces, digits, and the loops Whisper
// sometimes falls into (the same phrase or segment again and again).

import { normalize, toLatinDigits, toArabicDigits, BIDI_MARKS } from "./vendor/arabic-kit/text.js";

/** Two identical segments are merged only when the second starts at most this many seconds after the first ends. */
export const MERGE_GAP = 1;
export const DIGIT_MODES = Object.freeze(["keep", "latin", "arabic"]);
const BIDI_RE = new RegExp(`[${BIDI_MARKS}]`, "g");
const ZERO_WIDTH_RE = /[\u200B\u2060\uFEFF]/g;
const ARABIC_RE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-\uFEFF]/;

/** True when the text has Arabic letters. */
export function hasArabic(text) {
  return ARABIC_RE.test(String(text));
}

/**
 * Remove a phrase of 2-8 words that repeats more than `maxRepeats` times in a row, or a single word that
 * repeats more than `maxWordRepeats` times, keeping one copy. A single word gets a higher limit because
 * people do repeat one word for emphasis (لا لا لا لا). Returns { text, removed }.
 */
export function collapseRepeats(text, { maxRepeats = 3, maxWordRepeats = 6 } = {}) {
  const words = String(text).split(/\s+/).filter(Boolean);
  let removed = 0;
  const out = [];
  let i = 0;
  while (i < words.length) {
    let done = false;
    for (let n = 1; n <= 8 && !done; n++) {
      const limit = n === 1 ? maxWordRepeats : maxRepeats;
      if (i + n * (limit + 1) > words.length) continue;
      const unit = words.slice(i, i + n).join(" ");
      let k = 1;
      while (i + (k + 1) * n <= words.length && words.slice(i + k * n, i + (k + 1) * n).join(" ") === unit) k++;
      if (k > limit) {
        out.push(...words.slice(i, i + n));
        removed += k - 1;
        i += k * n;
        done = true;
      }
    }
    if (!done) {
      out.push(words[i]);
      i++;
    }
  }
  return { text: out.join(" "), removed };
}

/**
 * Clean one piece of transcript text.
 * Options: digits (keep | latin | arabic), normalize (search form), collapse (remove looping phrases, default true).
 */
export function cleanText(text, { digits = "keep", normalize: norm = false, collapse = true } = {}) {
  if (!DIGIT_MODES.includes(digits)) throw new RangeError(`digits must be one of ${DIGIT_MODES.join(", ")}`);
  let s = String(text).replace(/\r\n?/g, "\n").replace(BIDI_RE, "").replace(ZERO_WIDTH_RE, "");
  let removed = 0;
  s = s
    .split("\n")
    .map((line) => {
      let l = line.replace(/[ \t\u00A0\u202F]+/g, " ").trim();
      if (collapse) {
        const c = collapseRepeats(l);
        l = c.text;
        removed += c.removed;
      }
      // No space before Arabic or Latin punctuation that ends a word, so ".env" or ":8080" keep their space.
      return l.replace(/\s+([،؛؟.,!?:;]+)(?=\s|$|["'»”)\]])/g, "$1");
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (digits === "latin") s = toLatinDigits(s);
  // Words with Latin letters (COVID-19, MP4, v1.9.6) are names and codes: their digits are left alone.
  else if (digits === "arabic") s = s.replace(/\S+/g, (w) => (/[A-Za-z]/.test(w) ? w : toArabicDigits(w)));
  // Normalize line by line, so the line breaks stay.
  if (norm) s = s.split("\n").map((l) => normalize(l)).join("\n");
  return { text: s, repeatsRemoved: removed };
}

/**
 * Clean the segments of a transcript: clean each text, drop segments with no letter or digit, and merge a segment that
 * repeats the one before it word for word with no pause between (a Whisper loop). Returns { segments, notes }.
 */
export function cleanSegments(segments, options = {}) {
  const out = [];
  let repeats = 0;
  let merged = 0;
  let dropped = 0;
  for (const seg of segments) {
    const { text, repeatsRemoved } = cleanText(seg.text, options);
    repeats += repeatsRemoved;
    // A segment with no letter or digit (".", "...", "♪") is not speech; Whisper writes such marks on silence.
    if (!/[\p{L}\p{N}]/u.test(text)) {
      if (text) dropped++;
      continue;
    }
    const prev = out[out.length - 1];
    // Only a repeat that follows straight on (gap of at most MERGE_GAP seconds) is a loop; the same short
    // answer said twice with a pause between is kept twice.
    if (options.collapse !== false && prev && prev.text === text && Number(seg.start) - prev.end <= MERGE_GAP) {
      prev.end = round(Math.max(prev.end, seg.end));
      merged++;
      continue;
    }
    out.push({ start: round(seg.start), end: round(Math.max(seg.end, seg.start)), text });
  }
  const notes = [];
  if (repeats) notes.push(`Removed ${repeats} repeated ${repeats === 1 ? "phrase" : "phrases"} (a known Whisper loop).`);
  if (dropped) notes.push(`Dropped ${dropped} ${dropped === 1 ? "segment" : "segments"} with only punctuation or symbols.`);
  if (merged) notes.push(`Merged ${merged} ${merged === 1 ? "segment" : "segments"} that repeated the one before.`);
  return { segments: out, notes };
}

function round(n) {
  return Math.round(Number(n) * 1000) / 1000;
}
