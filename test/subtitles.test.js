import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTime, wrapWords, toCues, toSrt, toVtt, rtlLine, firstStrong } from "../src/subtitles.js";

const RLM = "\u200F";

test("formatTime writes SRT and VTT times", () => {
  assert.equal(formatTime(0), "00:00:00,000");
  assert.equal(formatTime(3723.5), "01:02:03,500");
  assert.equal(formatTime(59.9996, "."), "00:01:00.000");
  assert.equal(formatTime(-3), "00:00:00,000");
  assert.equal(formatTime(360000), "100:00:00,000");
});

test("wrapWords splits at spaces and keeps a long word whole", () => {
  assert.deepEqual(wrapWords("موعد التسليم النهائي هو الخامس عشر من شهر آذار", 20), ["موعد التسليم النهائي", "هو الخامس عشر من شهر", "آذار"]);
  assert.deepEqual(wrapWords("a verylongwordthatdoesnotfit b", 10), ["a", "verylongwordthatdoesnotfit", "b"]);
  assert.deepEqual(wrapWords("   "), []);
});

test("toCues shares a long segment's time by characters and keeps times in order", () => {
  const cues = toCues([{ start: 10, end: 20, text: "aaaa bbbb cccc dddd" }], { maxChars: 10, maxLines: 1 });
  assert.deepEqual(cues.map((c) => c.lines), [["aaaa bbbb"], ["cccc dddd"]]);
  assert.equal(cues[0].start, 10);
  assert.equal(cues[0].end, 15);
  assert.equal(cues[1].end, 20);
  const fixed = toCues([{ start: 5, end: 5, text: "x" }, { start: 4, end: 6, text: "y" }]);
  assert.ok(fixed[0].end > fixed[0].start);
  assert.ok(fixed[1].start >= fixed[0].start);
  assert.throws(() => toCues([], { maxChars: 5 }), RangeError);
  assert.throws(() => toCues([], { maxLines: 0 }), RangeError);
});

test("right-to-left mark only where an Arabic line would start left-to-right", () => {
  assert.equal(firstStrong("15 آذار"), "rtl");
  assert.equal(firstStrong("Excel ثم"), "ltr");
  assert.equal(firstStrong("2026"), null);
  assert.equal(rtlLine("الاجتماع غدا"), "الاجتماع غدا");
  assert.equal(rtlLine("Excel هو البرنامج"), `${RLM}Excel هو البرنامج`);
  assert.equal(rtlLine("Meeting at 10"), "Meeting at 10");
  assert.equal(rtlLine("الاجتماع", "always"), `${RLM}الاجتماع`);
  assert.equal(rtlLine("Excel هو", "never"), "Excel هو");
});

test("toSrt writes numbered cues with a BOM", () => {
  const srt = toSrt([
    { start: 0, end: 2.5, text: "مرحبا بكم" },
    { start: 2.5, end: 4, text: "Zoom --> غدا" },
  ]);
  assert.equal(srt, `\uFEFF1\n00:00:00,000 --> 00:00:02,500\nمرحبا بكم\n\n2\n00:00:02,500 --> 00:00:04,000\n${RLM}Zoom -> غدا\n`);
  assert.ok(!toSrt([{ start: 0, end: 1, text: "x" }], { bom: false }).startsWith("\uFEFF"));
  assert.throws(() => toSrt([], { rtl: "left" }), RangeError);
});

test("toVtt writes the header, dot times and escapes & < >", () => {
  const vtt = toVtt([{ start: 61, end: 62.25, text: "A & B <i>x</i>" }]);
  assert.equal(vtt, "WEBVTT\n\n00:01:01.000 --> 00:01:02.250\nA &amp; B &lt;i&gt;x&lt;/i&gt;\n");
  assert.equal(toVtt([]), "WEBVTT\n\n");
});

test("subtitle text never has a blank line inside a cue", () => {
  const vtt = toVtt([{ start: 0, end: 1, text: "سطر\n\nآخر" }]);
  assert.equal(vtt, "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nسطر آخر\n");
});
