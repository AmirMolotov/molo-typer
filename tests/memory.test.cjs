const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const { diffMemoryLine, alignMemoryTokens, recallDuration, reviewRecallAnswer } = runInNewContext(
  readFileSync(join(__dirname, "../ui/memory.js"), "utf8") +
    "\n({ diffMemoryLine, alignMemoryTokens, recallDuration, reviewRecallAnswer });",
  { difficulties: { hard: {}, normal: { target: (text) => text.toLowerCase() } } }
);

test("submitted answers apply the difficulty rule and normalize accents and spacing", () => {
  const decomposedAnswer = "  CAFE\u0301   NOIR  ";
  assert.equal(reviewRecallAnswer("café noir", decomposedAnswer, "normal").counts.correct, 2);
  assert.equal(reviewRecallAnswer("café noir", decomposedAnswer, "hard").counts.changed, 2);
});

test("recall time grows with lyric length and stays between half a second and two seconds", () => {
  assert.equal(recallDuration(2), 0.5);
  assert.equal(recallDuration(10), 0.75);
  assert.equal(recallDuration(25), 1.5);
  assert.equal(recallDuration(35), 2);
  assert.equal(recallDuration(100), 2);
});

test("aligns omissions, replacements, and insertions without shifting correct words", () => {
  const diff = diffMemoryLine("I still hear your voice at night", "I hear youre voice late at night");
  assert.equal(diff.counts.correct, 5);
  assert.equal(diff.aligned.length, 8);
  const edits = Array.from(diff.aligned.filter(({ kind }) => kind !== "correct"), ({ kind, left, right }) =>
    [kind, diff.left[left]?.text, diff.right[right]?.text]
  );
  assert.deepEqual(edits, [
    ["missing", "still", undefined],
    ["changed", "your", "youre"],
    ["extra", undefined, "late"]
  ]);
});

test("handles repeated words, blank answers, and lyrics without spaces", () => {
  assert.equal(diffMemoryLine("go go now", "go now").counts.correct, 2);
  assert.equal(diffMemoryLine("go go now", "").counts.missing, 3);
  const chinese = diffMemoryLine("你好世界", "你好");
  assert.equal(chinese.counts.correct, 1);
  assert.equal(chinese.counts.missing, 1);
  assert.equal(chinese.left.map(({ gap, text }) => gap + text).join(""), "你好世界");
});

test("keeps the exact characters around an inserted letter", () => {
  const diff = alignMemoryTokens(Array.from("your"), Array.from("youre"));
  assert.deepEqual(Array.from(diff, ({ kind }) => kind), ["correct", "correct", "correct", "correct", "extra"]);
});
