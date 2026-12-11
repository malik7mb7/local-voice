import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanText, cleanSegments, collapseRepeats, hasArabic } from "../src/clean.js";

test("cleanText removes direction marks and zero-width characters and tidies spaces", () => {
  const r = cleanText("  الاجتماع \u200Fيوم\u200E   الخميس\u2066 15\u2069 \u200B ؟ ");
  assert.equal(r.text, "الاجتماع يوم الخميس 15؟");
});

test("cleanText converts digits on request and keeps them by default", () => {
  assert.equal(cleanText("في ٢٠٢٦ و 15").text, "في ٢٠٢٦ و 15");
  assert.equal(cleanText("في ٢٠٢٦ و 15", { digits: "latin" }).text, "في 2026 و 15");
  assert.equal(cleanText("في ٢٠٢٦ و 15", { digits: "arabic" }).text, "في ٢٠٢٦ و ١٥");
  assert.throws(() => cleanText("x", { digits: "roman" }), RangeError);
});

test("cleanText normalizes for search on request", () => {
  assert.equal(cleanText("إِلَى المَدْرَسَةِ", { normalize: true }).text, "الي المدرسة");
});

test("collapseRepeats removes a looping phrase but keeps normal repetition", () => {
  assert.deepEqual(collapseRepeats("شكرا شكرا شكرا شكرا شكرا شكرا شكرا"), { text: "شكرا", removed: 6 });
  assert.deepEqual(collapseRepeats("شكرا لكم شكرا لكم شكرا لكم شكرا لكم"), { text: "شكرا لكم", removed: 3 });
  assert.deepEqual(collapseRepeats("لا لا لا لا لا"), { text: "لا لا لا لا لا", removed: 0 });
  assert.deepEqual(collapseRepeats("نعم نعم"), { text: "نعم نعم", removed: 0 });
  assert.deepEqual(collapseRepeats("قال لا لا لا"), { text: "قال لا لا لا", removed: 0 });
  const loop = "بدأ الاجتماع " + "اشتركوا في القناة ".repeat(6) + "انتهى";
  assert.deepEqual(collapseRepeats(loop), { text: "بدأ الاجتماع اشتركوا في القناة انتهى", removed: 5 });
  assert.equal(cleanText("نعم نعم نعم نعم نعم", { collapse: false }).text, "نعم نعم نعم نعم نعم");
});

test("cleanSegments drops empty segments, merges repeated ones and reports it", () => {
  const { segments, notes } = cleanSegments([
    { start: 0, end: 1.2345, text: " مرحبا بكم " },
    { start: 1.2345, end: 2, text: "   " },
    { start: 2, end: 3, text: "شكرا لكم" },
    { start: 3, end: 4, text: "شكرا لكم" },
    { start: 4, end: 5, text: "تم تم تم تم تم تم تم" },
  ]);
  assert.deepEqual(segments, [
    { start: 0, end: 1.235, text: "مرحبا بكم" },
    { start: 2, end: 4, text: "شكرا لكم" },
    { start: 4, end: 5, text: "تم" },
  ]);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /Removed 6 repeated phrases/);
  assert.match(notes[1], /Merged 1 segment/);
  assert.equal(cleanSegments([{ start: 0, end: 1, text: "a" }, { start: 1, end: 2, text: "a" }], { collapse: false }).segments.length, 2);
});

test("cleanSegments drops segments that are only punctuation or symbols", () => {
  const { segments, notes } = cleanSegments([
    { start: 0, end: 8, text: " ." },
    { start: 8, end: 9, text: "♪ ..." },
    { start: 9, end: 10, text: "٣" },
  ]);
  assert.deepEqual(segments, [{ start: 9, end: 10, text: "٣" }]);
  assert.match(notes[0], /Dropped 2 segments with only punctuation or symbols/);
});

test("hasArabic", () => {
  assert.equal(hasArabic("Meeting at 10"), false);
  assert.equal(hasArabic("اجتماع"), true);
  assert.equal(hasArabic("ﻻ"), true);
});

test("a merged repeat keeps an end time rounded to milliseconds", () => {
  const { segments } = cleanSegments([
    { start: 1, end: 2.1, text: "مرحبا" },
    { start: 2.1, end: 12.340000000000002, text: "مرحبا" },
  ]);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].end, 12.34);
});
