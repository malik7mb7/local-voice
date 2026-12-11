// Error rates: character error rate (CER) and word error rate (WER), defined as in arabic-ocr
// (edit distance divided by the length of the true text), so the numbers of both tools compare.

import { normalize } from "./vendor/arabic-kit/text.js";
import { cleanText } from "./clean.js";

const PUNCTUATION = /[\p{P}\p{S}]/gu;

/** Edit distance (insertions, deletions, substitutions) between two arrays. */
export function editDistance(a, b) {
  if (a.length < b.length) [a, b] = [b, a];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let cur = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

/**
 * Text as it is compared: one line, single spaces, no direction marks.
 * normalized: also no punctuation, no diacritics or tatweel, one form of alef and yaa, Latin digits, lower case
 * (the usual way speech recognition is scored, since speech has no punctuation).
 */
export function comparable(text, { normalized = false } = {}) {
  let s = cleanText(text, { collapse: false }).text;
  if (normalized) s = normalize(s.replace(PUNCTUATION, " "), { digits: "latin" }).toLowerCase();
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Compare a transcript with the true text. Returns { chars, charEdits, cer, words, wordEdits, wer, extraWords }.
 * An empty true text (a silence clip) gives no rate: cer and wer are null, and extraWords counts the
 * words the engine invented.
 */
export function score(reference, hypothesis, options = {}) {
  const ref = comparable(reference, options);
  const hyp = comparable(hypothesis, options);
  const refChars = [...ref];
  const refWords = ref ? ref.split(" ") : [];
  const hypWords = hyp ? hyp.split(" ") : [];
  const charEdits = editDistance(refChars, [...hyp]);
  const wordEdits = editDistance(refWords, hypWords);
  return {
    chars: refChars.length,
    charEdits,
    cer: refChars.length ? charEdits / refChars.length : null,
    words: refWords.length,
    wordEdits,
    wer: refWords.length ? wordEdits / refWords.length : null,
    extraWords: refWords.length ? 0 : hypWords.length,
  };
}
