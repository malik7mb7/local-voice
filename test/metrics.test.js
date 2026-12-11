import { test } from "node:test";
import assert from "node:assert/strict";
import { editDistance, score, comparable } from "../src/metrics.js";

test("editDistance", () => {
  assert.equal(editDistance([..."kitten"], [..."sitting"]), 3);
  assert.equal(editDistance([], [..."abc"]), 3);
  assert.equal(editDistance(["a", "b"], ["a", "b"]), 0);
});

test("score gives CER and WER against the true text", () => {
  const r = score("على سلمى أن ترسل التقرير", "على سلم أن ترسل التقرير");
  assert.equal(r.words, 5);
  assert.equal(r.wordEdits, 1);
  assert.equal(r.wer, 0.2);
  assert.equal(r.charEdits, 1);
  assert.equal(r.chars, [..."على سلمى أن ترسل التقرير"].length);
});

test("normalized scoring ignores punctuation, diacritics, alef forms and digit style", () => {
  assert.equal(comparable("إلى الإدارة، قبل الخميس!", { normalized: true }), "الي الادارة قبل الخميس");
  const r = score("هل انتهينا من المراجعة؟", "هَل إنتهينا من المراجعة", { normalized: true });
  assert.equal(r.wer, 0);
  assert.equal(score("في ٢٠٢٦", "في 2026", { normalized: true }).cer, 0);
  assert.ok(score("هل انتهينا؟", "هل انتهينا").cer > 0);
});

test("an empty true text gives no rate and counts invented words", () => {
  const r = score("", "شكرا للمشاهدة");
  assert.equal(r.cer, null);
  assert.equal(r.wer, null);
  assert.equal(r.extraWords, 2);
  assert.equal(score("\n", "").extraWords, 0);
});
