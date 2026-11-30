"use strict";

const memoryWordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });

function recallDuration(characters) {
  return Math.min(2, 0.5 + Math.max(0, characters - 5) * 0.05);
}

function memoryWords(text) {
  const tokens = [];
  for (const match of text.matchAll(/\S+/gu)) {
    let gap = match.index > 0 ? " " : "";
    let word = "";
    let hasWord = false;
    for (const { segment, isWordLike } of memoryWordSegmenter.segment(match[0])) {
      if (isWordLike && hasWord) {
        tokens.push({ gap, text: word });
        gap = word = "";
      }
      word += segment;
      hasWord ||= isWordLike;
    }
    tokens.push({ gap, text: word });
  }
  return tokens;
}

function alignMemoryTokens(expected, answer) {
  const columns = answer.length + 1;
  const choices = new Uint8Array((expected.length + 1) * columns);
  let previous = new Int32Array(columns);
  let current = new Int32Array(columns);
  // Prefer more exact matches when two alignments need the same number of edits.
  const edit = Math.min(expected.length, answer.length) + 1;
  for (let column = 1; column < columns; column++) previous[column] = column * edit;
  for (let row = 1; row <= expected.length; row++) {
    current[0] = row * edit;
    for (let column = 1; column < columns; column++) {
      const diagonal = previous[column - 1] + (expected[row - 1] === answer[column - 1] ? -1 : edit);
      const missing = previous[column] + edit;
      const extra = current[column - 1] + edit;
      const best = Math.min(diagonal, missing, extra);
      current[column] = best;
      choices[row * columns + column] = best === diagonal ? 0 : best === missing ? 1 : 2;
    }
    [previous, current] = [current, previous];
  }

  const aligned = [];
  let row = expected.length;
  let column = answer.length;
  while (row || column) {
    const choice = !row ? 2 : !column ? 1 : choices[row * columns + column];
    if (choice === 1) aligned.push({ kind: "missing", left: --row });
    else if (choice === 2) aligned.push({ kind: "extra", right: --column });
    else {
      const left = --row;
      const right = --column;
      aligned.push({ kind: expected[left] === answer[right] ? "correct" : "changed", left, right });
    }
  }
  return aligned.reverse();
}

function diffMemoryLine(expected, answer) {
  const left = memoryWords(expected);
  const right = memoryWords(answer);
  const aligned = alignMemoryTokens(left.map(({ text }) => text), right.map(({ text }) => text));
  const counts = { correct: 0, changed: 0, missing: 0, extra: 0 };
  for (const { kind } of aligned) counts[kind]++;
  return { left, right, aligned, counts };
}

function appendMemoryEdit(parent, tag, text) {
  const tail = parent.lastChild;
  if (tail?.localName === tag) tail.append(text);
  else {
    const part = document.createElement(tag);
    part.textContent = text;
    parent.append(part);
  }
}

function appendMemoryWordChange(expectedLine, answerLine, left, right) {
  const expected = characters(left.text);
  const answer = characters(right.text);
  expectedLine.append(left.gap);
  answerLine.append(right.gap);
  for (const part of alignMemoryTokens(expected, answer)) {
    if (part.kind === "correct") {
      expectedLine.append(expected[part.left]);
      answerLine.append(answer[part.right]);
    } else {
      if (part.left !== undefined) appendMemoryEdit(expectedLine, "del", expected[part.left]);
      if (part.right !== undefined) appendMemoryEdit(answerLine, "ins", answer[part.right]);
    }
  }
}

function memoryAnswerRow(label, text) {
  const row = document.createElement("p");
  const caption = document.createElement("span");
  const content = document.createElement("span");
  caption.textContent = label;
  content.dir = "auto";
  if (text) content.textContent = text;
  row.append(caption, content);
  return { row, content };
}

function reviewRecallAnswer(expected, value, difficulty) {
  const text = difficulties[difficulty].target?.(value) ?? value;
  const answer = text.normalize("NFC").trim().replace(/\s+/gu, " ");
  return diffMemoryLine(expected.normalize("NFC"), answer);
}

function recallReviewSummary(index, { counts }) {
  const edits = ["changed", "missing", "extra"].filter((kind) => counts[kind])
    .map((kind) => `${number.format(counts[kind])} ${kind}`);
  return `Clip ${index + 1} · ${edits.join(" · ") || "All words correct"}`;
}

function recallComparison(diff) {
  const expectedLine = memoryAnswerRow("Expected");
  const answerLine = memoryAnswerRow("You typed", diff.right.length ? "" : "No answer");
  for (const part of diff.aligned) {
    const left = diff.left[part.left];
    const right = diff.right[part.right];
    if (part.kind === "changed") appendMemoryWordChange(expectedLine.content, answerLine.content, left, right);
    else if (part.kind === "missing") {
      expectedLine.content.append(left.gap);
      appendMemoryEdit(expectedLine.content, "del", left.text);
    } else if (part.kind === "extra") {
      answerLine.content.append(right.gap);
      appendMemoryEdit(answerLine.content, "ins", right.text);
    } else {
      expectedLine.content.append(left.gap + left.text);
      answerLine.content.append(right.gap + right.text);
    }
  }
  return [expectedLine.row, answerLine.row];
}

function showRecallFeedback(index, review) {
  const correct = review.counts.correct === review.aligned.length;
  const summary = byId("recall-feedback-summary");
  summary.textContent = recallReviewSummary(index, review);
  summary.classList.toggle("recall-correct", correct);
  byId("recall-feedback-detail").replaceChildren(...(correct ? [] : recallComparison(review)));
}

function renderMemoryResults(track, reviews, milliseconds) {
  const list = document.createDocumentFragment();
  let correct = 0;
  let total = 0;
  for (const [index, review] of reviews.entries()) {
    correct += review.counts.correct;
    total += review.aligned.length;
    const item = document.createElement("li");
    item.className = "recall-comparison";
    const summary = document.createElement("p");
    summary.className = "memory-line-summary";
    summary.textContent = recallReviewSummary(index, review);
    item.append(summary, ...recallComparison(review));
    list.append(item);
  }
  byId("results-track").textContent = `${track.title} · ${playModes[track.mode].title} · ${difficulties[track.difficulty].label}`;
  byId("results-score").textContent = percentage.format(correct / total);
  byId("memory-summary").textContent = `${number.format(correct)} of ${number.format(total)} words correct. Extra words count in the total.`;
  byId("recall-time").textContent = `Active time ${finishTime(milliseconds)} · Correction replays excluded`;
  byId("memory-review").replaceChildren(list);
  return correct / total;
}
