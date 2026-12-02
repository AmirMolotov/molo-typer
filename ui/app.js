"use strict";

const byId = (id) => document.getElementById(id);
const typing = byId("typing");
const lyric = byId("lyric");
const transcript = byId("transcript");
const play = byId("play");
const replay = byId("replay");
const wave = byId("wave");
const save = byId("save");
const saveLrc = byId("save-lrc");
const editorAudio = byId("editor-audio");
const editorLyrics = byId("editor-lyrics");
const editorBack = byId("editor-back");
const editorLanguages = byId("editor-languages");
const editorDetails = byId("editor-details");
const stampLine = byId("stamp-line");
const song = byId("song");
const lrc = byId("lrc");
const cover = byId("cover");
const removeCover = byId("remove-cover");
const songName = byId("song-name");
const artistName = byId("artist-name");
const library = byId("saved-songs");
const managerSongs = byId("manager-songs");
const selectAllSongs = byId("select-all-songs");
const importBundles = byId("import-bundles");
const exportBundle = byId("export-bundle");
const deleteSongs = byId("delete-songs");
const confirmDelete = byId("confirm-delete");
const managerBack = byId("manager-back");
const selectedSongs = new Set();
const difficultyField = byId("difficulty");
const modePicker = byId("play-modes");
const recallPrompt = byId("recall-prompt");
const recallSubmit = byId("recall-submit");
const reward = byId("reward");
const cue = byId("cue");
const results = byId("results");
const listenAudio = byId("listen-audio");
const listenLyrics = byId("listen-lyrics");
const listenLyricView = byId("listen-lyric-view");
const listenFollow = byId("listen-follow");
const listenToggle = byId("listen-toggle");
const listenCompact = byId("listen-compact");
const listenPrevious = byId("listen-previous");
const listenNext = byId("listen-next");
const listenSeek = byId("listen-seek");
const listenProgress = byId("listen-progress");
const listenRewind = byId("listen-rewind");
const listenForward = byId("listen-forward");
const listenVolume = byId("listen-volume");
const gameProgress = byId("game-progress");
const context = new AudioContext();
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const characters = (value) => Array.from(segmenter.segment(value.normalize("NFC")), ({ segment }) => segment);
const difficulties = {
  easy: { label: "Easy", key: "easy-v1", detail: "Type lowercase letters and spaces.", target: easyLyric },
  normal: { label: "Normal", key: "normal-v4", detail: "Type in lowercase. Skip words in parentheses.", target: normalLyric },
  hard: { label: "Hard", key: "hard-v3", detail: "Match the lyric’s original capitalization." }
};
const playModes = {
  standard: { name: "Standard", title: "Play", detail: "The next clip starts as soon as you match the lyric." },
  memory: { name: "Memory", title: "Memory mode", detail: "Start typing while the lyric is visible. Keep going after it disappears." },
  listen: { name: "Listen", title: "Listen mode", detail: "Listen and type at the same time. Press Enter when you’re ready for the next clip." }
};
const modeName = (mode) => mode === "words" ? "Word by Word" : playModes[mode].name;
const number = new Intl.NumberFormat();
const percentage = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const finishDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const addedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

let nextRequest = 0;
const requests = new Map();
window.receive = ({ id, result, error }) => {
  const request = requests.get(id);
  if (!request) return;
  requests.delete(id);
  clearTimeout(request.timeout);
  if (error) request.reject(new Error(error));
  else request.resolve(result);
};

function host(action, fields) {
  return new Promise((resolve, reject) => {
    const id = ++nextRequest;
    const timeout = setTimeout(() => {
      requests.delete(id);
      reject(new Error("The request took too long to respond. Try again."));
    }, 8000);
    requests.set(id, { resolve, reject, timeout });
    window.ipc.postMessage(JSON.stringify({ id, action, ...fields }));
  });
}

let session;
let index = 0;
let source;
let offset = 0;
let startedAt = 0;
let heard = false;
let complete = false;
let frame = 0;
let revision = 0;
let expected = [];
let waveform = [];
let audioFile;
let coverFile;
let editingSong;
let editorReturn = "menu";
let editorAudioUrl;
let editorDirty = false;
let loadedLyrics = "";
let busy = false;
const libraryConnections = new Map();
let transcriptMatchEnd = 0;
let savedSongs = [];
let leaderboardRecords = new Map();
let runStats;
let clipStats;
let previewTimer;
let pendingPlay;
let listening;
let listenUrl;
let listenCues = [];
let listenBrowse = null;
let listenWindow = { anchor: null, key: "" };
let listenFrame = 0;
let listenWheel = { delta: 0, at: 0 };

const selectedDifficulty = () => difficultyField.querySelector(":checked").value;
const chunk = () => session?.chunks[index];
const isRecallMode = (mode) => mode === "memory" || mode === "listen";
const recallMode = () => session && isRecallMode(session.mode);
const isLyricsfile = (text) => /^(?:version|metadata)\s*:/m.test(text.trimStart()) || /^\{/.test(text.trimStart());
const clipLength = () => chunk()
  ? Math.min(chunk().end - chunk().start, session.mode === "listen" && !clipStats?.correcting ? chunk().recallSeconds : Infinity)
  : 0;
const elapsed = () => source ? Math.min(clipLength(), offset + context.currentTime - startedAt) : offset;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const finishTime = (milliseconds) => `${clock(milliseconds / 1000)}.${String(Math.floor(milliseconds / 10) % 100).padStart(2, "0")}`;
const bpmLabel = (bpm) => bpm === undefined ? "Finding BPM…" : bpm === null ? "BPM unavailable" : `≈${bpm} BPM`;
const upcoming = byId("up-next");

function renderSongTime(prefix, position, duration) {
  const elapsed = byId(`${prefix}-elapsed`);
  const remaining = byId(`${prefix}-remaining`);
  const passed = clock(position);
  const left = duration === undefined ? "—" : clock(Math.max(0, Math.floor(duration) - Math.floor(position)));
  if (elapsed.textContent !== passed) elapsed.textContent = passed;
  if (remaining.textContent !== left) remaining.textContent = left;
  return duration === undefined ? "Unavailable" : `${passed} elapsed, ${left} remaining, ${clock(duration)} total`;
}

function showPage(page) {
  if (page !== "listen") stopListening();
  if (page !== "setup") editorAudio.pause();
  if (page !== "history" && !byId("history").hidden) leaveHistory();
  for (const id of ["menu", "song-library", "library-manager", "setup", "listen", "history", "multiplayer", "settings", "session"]) byId(id).hidden = id !== page;
  byId("topbar").hidden = page === "menu";
  if (page === "library-manager") renderLibraryManager();
  if (page === "multiplayer") {
    syncRaceLayout();
    renderRaceSongOptions();
    refreshPublicRooms();
  } else clearTimeout(publicRoomsTimer);
  window.scrollTo(0, 0);
  if (page === "multiplayer") focusRacePanel();
  else if (page !== "session") byId(page).querySelector("h1").focus();
}

function openManager(from) {
  managerBack.dataset.page = from;
  managerBack.textContent = { menu: "Back to main menu", "song-library": "Back to song select", multiplayer: "Back to multiplayer" }[from];
  showPage("library-manager");
}

function withoutAsides(lyric, preserveOffsets = false) {
  const openings = [];
  let result = "";
  for (const character of lyric) {
    if (character === "(") openings.push(result.length);
    if (character === ")" && openings.length) {
      const start = openings.pop();
      const padding = preserveOffsets ? "\0".repeat(result.length + 1 - start) : "";
      result = result.slice(0, start) + padding;
    }
    else result += character;
  }
  return result;
}

function normalLyric(lyric) {
  return withoutAsides(lyric).trim().replace(/\s+/g, " ").toLowerCase();
}

function easyLyric(lyric) {
  return Array.from(segmenter.segment(lyric.toLowerCase()), ({ segment }) =>
    /^\s$/u.test(segment) ? " " : /^\p{L}/u.test(segment) ? segment.replace(/[^\p{L}\p{M}\u200c\u200d]/gu, "") : ""
  ).join("").replace(/ +/g, " ").trim();
}

function coverImage(file) {
  const image = document.createElement("img");
  const url = URL.createObjectURL(file);
  image.alt = "";
  const release = () => URL.revokeObjectURL(url);
  image.onload = image.onerror = release;
  image.src = url;
  return image;
}

function setCover(file) {
  coverFile = file;
  const preview = byId("cover-preview");
  preview.replaceChildren(...(file ? [coverImage(file)] : []));
  const name = byId("cover-name");
  name.textContent = file?.name ?? (file ? "Saved cover" : "PNG, JPEG, WebP or GIF");
  name.title = file?.name ?? "";
  removeCover.hidden = !file;
}

function status(message, error = false) {
  const element = byId("status");
  if (element.textContent !== message) element.textContent = message;
  element.classList.toggle("error", error);
}

function sourceStatus(message, error = false) {
  const element = byId("source-status");
  element.textContent = message;
  element.classList.toggle("error", error);
}

function animateFeedback(element, keyframes, duration) {
  if (session?.race) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const animation of element.getAnimations()) animation.cancel();
  return element.animate(keyframes, { duration, easing: "cubic-bezier(.16, 1, .3, 1)" });
}

function renderStats(current = false) {
  const best = leaderboardRecords.get(session.id)?.best?.[leaderboardKey(session.mode, session.difficulty)];
  byId("score").textContent = number.format(runStats.score);
  byId("streak").textContent = number.format(runStats.streak);
  byId("best-label").textContent = `Best · ${difficulties[session.difficulty].label}`;
  byId("best").textContent = best === undefined ? "—" : number.format(best);
  const correct = runStats.characters + (current ? clipStats.prefix : 0);
  const milliseconds = runStats.milliseconds + (current && clipStats.started !== undefined ? performance.now() - clipStats.started : 0);
  byId("wpm-value").textContent = milliseconds ? number.format(Math.round(correct * 12000 / Math.max(milliseconds, 1000))) : "—";
}

function resetRun() {
  index = 0;
  complete = false;
  runStats = { score: 0, streak: 0, characters: 0, milliseconds: 0, misses: 0, inputs: 0, clean: 0, mistakes: [], started: performance.now() };
  if (recallMode()) runStats.reviews = [];
  byId("recall-feedback-summary").textContent = "";
  byId("recall-feedback-detail").replaceChildren();
  reward.textContent = "";
  resetReplay();
  showChunk();
}

function draw() {
  cancelAnimationFrame(frame);
  const { width, height } = wave.getBoundingClientRect();
  if (width === 0 || height === 0) return;
  const scale = devicePixelRatio;
  const pixelsWide = Math.round(width * scale);
  const pixelsHigh = Math.round(height * scale);
  if (wave.width !== pixelsWide || wave.height !== pixelsHigh) {
    wave.width = pixelsWide;
    wave.height = pixelsHigh;
  }
  const ctx = wave.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const length = clipLength();
  const played = elapsed();
  const count = Math.max(1, Math.floor(width / 6));
  for (let bar = 0; bar < count; bar++) {
    const fraction = (bar + 0.5) / count;
    const strength = waveform[Math.floor(fraction * waveform.length)] ?? 0;
    const size = 2 + strength * (height - 4);
    const position = (bar * width) / count;
    ctx.fillStyle = length && fraction <= played / length ? "#d1b2ff" : "#625671";
    ctx.beginPath();
    ctx.roundRect(position, (height - size) / 2, Math.min(3, width / count), size, 1.5);
    ctx.fill();
  }
  const label = session?.mode === "listen"
    ? `Clip ${played.toFixed(2)} / ${length.toFixed(2)} s`
    : `Clip ${clock(played)} / ${clock(length)}`;
  if (byId("time").textContent !== label) byId("time").textContent = label;
  if (chunk()) {
    const duration = session.buffer.duration;
    const position = Math.min(duration, chunk().start + played);
    gameProgress.value = position;
    const songTime = renderSongTime("game", position, duration);
    if (gameProgress.getAttribute("aria-valuetext") !== songTime) gameProgress.setAttribute("aria-valuetext", songTime);
    updatePracticeWord(source ? position : -1);
  }
  if (source) frame = requestAnimationFrame(draw);
}

function measureWave() {
  if (!chunk()) return [];
  const { start } = chunk();
  const { sampleRate, length } = session.buffer;
  const data = Array.from({ length: session.buffer.numberOfChannels }, (_, channel) => session.buffer.getChannelData(channel));
  const begin = Math.floor(start * sampleRate);
  const last = Math.min(length, Math.ceil((start + clipLength()) * sampleRate));
  const count = 192;
  const bars = Array.from({ length: count }, (_, index) => {
    const from = begin + Math.floor((last - begin) * index / count);
    const to = begin + Math.ceil((last - begin) * (index + 1) / count);
    const stride = Math.max(1, Math.floor((to - from) / 200));
    let peak = 0;
    for (const channel of data) {
      for (let sample = from; sample < to; sample += stride) peak = Math.max(peak, Math.abs(channel[sample]));
    }
    return peak;
  });
  const max = Math.max(0.04, ...bars);
  return bars.map((peak) => Math.sqrt(peak / max));
}

function playerState() {
  play.classList.toggle("playing", Boolean(source));
  play.setAttribute("aria-label", source ? "Pause clip" : heard ? "Play clip again" : "Play clip");
  draw();
}

function stop() {
  if (!source) return;
  offset = elapsed();
  source.onended = null;
  source.stop();
  source.disconnect();
  source = undefined;
  playerState();
}

async function start() {
  const target = chunk();
  const attempt = clipStats;
  if (!target || complete || source) return;
  try {
    await context.resume();
    if (target !== chunk() || attempt !== clipStats || complete || source) return;
    if (offset >= clipLength()) {
      offset = 0;
      heard = false;
    }
    const node = context.createBufferSource();
    node.buffer = session.buffer;
    node.connect(context.destination);
    node.onended = () => {
      if (source !== node) return;
      node.disconnect();
      source = undefined;
      offset = clipLength();
      heard = true;
      playerState();
      if (clipStats.correcting) advanceRecall();
      else if (session.mode === "listen") status("Press Enter to submit, or replay the clip.");
      else if (!recallMode() && typing.getAttribute("aria-invalid") !== "true") status("Clip paused. Finish the lyric to continue.");
    };
    startedAt = context.currentTime;
    node.start(startedAt, target.start + offset, clipLength() - offset);
    source = node;
    playerState();
    if (clipStats.correcting) return;
    if (recallMode()) clipStats.recallStarted ??= performance.now();
    if (session.mode === "listen") {
      if (typing.disabled) enableRecallTyping("Type what you hear");
      else status("Press Enter to submit this line.");
    } else if (session.mode === "memory") {
      if (!clipStats.previewed) previewMemoryLyric(target.lyric);
      else if (!typing.disabled) status("Press Enter to submit this line.");
    } else if (typing.getAttribute("aria-invalid") !== "true") {
      status("Listening… you can type while the clip plays.");
    }
  } catch {
    if (target === chunk() && attempt === clipStats && !complete) {
      if (clipStats.correcting) advanceRecall();
      else status("Playback couldn’t start. Press Play to try again.", true);
    }
  }
}

function renderProgress() {
  const total = session.chunks.length;
  byId("counter").textContent = complete ? `${total} of ${total} clips complete` : `Clip ${index + 1} of ${total}`;
  const steps = byId("steps");
  if (total <= 24) {
    steps.replaceChildren(...session.chunks.map((_, step) => {
      const bar = document.createElement("span");
      bar.className = complete || step < index ? "done" : step === index ? "current" : "";
      return bar;
    }));
  } else {
    const bar = document.createElement("progress");
    bar.max = total;
    bar.value = complete ? total : index + 1;
    steps.replaceChildren(bar);
  }
}

function timedTypingRanges(cue, difficulty, expected) {
  if (!cue.words?.length || cue.words.map(({ text }) => text).join("") !== cue.sourceLyric) return [];
  const transform = difficulties[difficulty].target ?? ((text) => text);
  // Keep the original word boundaries while mapping around omitted asides.
  const source = difficulty === "normal" ? withoutAsides(cue.sourceLyric, true) : cue.sourceLyric;
  const typingText = (text) => characters(transform(text.replaceAll("\0", "")));
  let offset = 0;
  return cue.words.flatMap((word) => {
    const text = typingText(source.slice(offset, offset + word.text.length).trim());
    offset += word.text.length;
    const end = typingText(source.slice(0, offset).trimEnd()).length;
    const start = end - text.length;
    if (!text.length || text.some((character, index) => character !== expected[start + index])) return [];
    return [{ start, end, time: word.start, until: word.end ?? cue.end }];
  });
}

function updatePracticeWord(time) {
  if (complete || session.race) return;
  if (session.mode === "listen" && clipStats.correcting && !lyric.hidden) {
    highlightWords(lyric.children, chunk(), time);
  } else if (session.mode === "standard" && clipStats.timedTyping?.length) {
    const word = clipStats.timedTyping.findLast(({ time: start, until }) => time >= start && time < until);
    if (word === clipStats.sungWord) return;
    clipStats.sungWord = word;
    paintLyric(clipStats.prefix, typing.getAttribute("aria-invalid") === "true");
  }
}

function paintLyric(prefix = 0, mistake = false) {
  const copy = document.createElement("span");
  copy.className = "lyric-copy";
  const sung = clipStats.sungWord;
  const part = (start, end) => expected.slice(start, end).join("");
  function append(target, start, end) {
    const from = Math.max(start, sung?.start ?? end);
    const to = Math.min(end, sung?.end ?? start);
    if (from >= to) {
      target.append(part(start, end));
      return;
    }
    const mark = document.createElement("span");
    mark.className = "sung-typing";
    mark.textContent = part(from, to);
    target.append(part(start, from), mark, part(to, end));
  }
  const matched = document.createElement("span");
  matched.className = "typed";
  append(matched, 0, prefix);
  const next = document.createElement("span");
  if (prefix < expected.length) {
    next.className = mistake ? "next mistake" : "next";
    append(next, prefix, prefix + 1);
  } else if (mistake) {
    next.className = "extra";
    next.setAttribute("aria-hidden", "true");
    next.textContent = "\u200b";
  }
  copy.append(matched, next);
  append(copy, prefix + 1, expected.length);
  lyric.replaceChildren(copy);
}

function showTranscript(matchEnd = transcriptMatchEnd) {
  if (typing.disabled) return;
  transcriptMatchEnd = matchEnd;
  const value = typing.value;
  const caretIndex = typing.selectionDirection === "backward" ? typing.selectionStart : typing.selectionEnd;
  const caret = document.createElement("span");
  caret.className = "transcript-caret";
  const pieces = document.createDocumentFragment();
  function appendText(start, end) {
    pieces.append(value.slice(start, Math.max(start, Math.min(end, matchEnd))));
    const mismatchStart = Math.max(start, matchEnd);
    if (end > mismatchStart) {
      const mismatch = document.createElement("span");
      mismatch.className = "mismatch";
      mismatch.textContent = value.slice(mismatchStart, end);
      pieces.append(mismatch);
    }
  }
  appendText(0, caretIndex);
  pieces.append(caret);
  appendText(caretIndex, value.length);
  transcript.replaceChildren(pieces);
}

function showChunk() {
  stop();
  clearTimeout(previewTimer);
  cue.classList.remove("correcting");
  revision++;
  offset = 0;
  heard = false;
  const target = chunk().lyric;
  expected = characters(target);
  const nextCues = recallMode() ? [] : session.chunks.slice(index + 1, index + 3);
  upcoming.replaceChildren(...nextCues.map(({ lyric }) => {
    const line = document.createElement("p");
    line.dir = "auto";
    line.textContent = lyric;
    return line;
  }));
  upcoming.hidden = !upcoming.childElementCount;
  clipStats = { prefix: 0, mistake: false, timingOpen: true, input: [], wrongAnswers: [] };
  if (session.mode === "standard" && !session.race) {
    clipStats.timedTyping = timedTypingRanges(chunk(), session.difficulty, expected);
  }
  waveform = measureWave();
  lyric.classList.remove("complete");
  typing.value = "";
  typing.removeAttribute("aria-invalid");
  play.disabled = false;
  replay.disabled = false;
  if (recallMode()) {
    lyric.hidden = true;
    lyric.removeAttribute("aria-label");
    lyric.replaceChildren();
    recallPrompt.hidden = true;
    recallSubmit.hidden = false;
    recallSubmit.disabled = typing.disabled = true;
    transcript.replaceChildren();
    status("Starting the clip…");
  } else {
    recallPrompt.hidden = recallSubmit.hidden = true;
    lyric.hidden = false;
    lyric.setAttribute("aria-label", target);
    typing.disabled = false;
    showTranscript(0);
    paintLyric();
    if (!session.race) animateFeedback(cue, [{ transform: "translateY(10px)", opacity: .55 }, { transform: "translateY(0)", opacity: 1 }], 380);
    renderStats();
    status("Press Play, then type the lyric.");
    typing.focus({ preventScroll: true });
  }
  renderProgress();
  playerState();
  start();
}

function previewMemoryLyric(text) {
  clipStats.previewed = true;
  lyric.textContent = text;
  lyric.hidden = false;
  enableRecallTyping("Type the lyric from memory");
  recallPrompt.hidden = true;
  previewTimer = setTimeout(() => {
    lyric.hidden = true;
    lyric.replaceChildren();
    recallPrompt.hidden = false;
  }, chunk().recallSeconds * 1000);
}

function enableRecallTyping(prompt) {
  recallPrompt.textContent = prompt;
  recallPrompt.hidden = false;
  typing.disabled = recallSubmit.disabled = false;
  status("Press Enter to submit this line.");
  showTranscript(0);
  typing.focus({ preventScroll: true });
}

function submitRecallLine() {
  if (!recallMode() || complete || typing.disabled) return;
  runStats.milliseconds += performance.now() - clipStats.recallStarted;
  const review = reviewRecallAnswer(chunk().lyric, typing.value, session.difficulty);
  runStats.reviews.push(review);
  showRecallFeedback(index, review);
  if (review.counts.correct === review.aligned.length) {
    advanceRecall();
    return;
  }
  rememberMistake([typing.value]);
  clearTimeout(previewTimer);
  stop();
  clipStats.correcting = true;
  play.disabled = replay.disabled = recallSubmit.disabled = typing.disabled = true;
  const timedReplay = session.mode === "listen" && Boolean(chunk().words?.length);
  lyric.hidden = !timedReplay;
  lyric.replaceChildren(...(timedReplay ? lyricNodes(chunk()) : []));
  transcript.replaceChildren();
  cue.classList.add("correcting");
  recallPrompt.textContent = "Correction replay";
  recallPrompt.hidden = false;
  heard = false;
  offset = 0;
  waveform = measureWave();
  playerState();
  status("Replaying the full line. This time is excluded.");
  start();
}

function advanceRecall() {
  if (index + 1 < session.chunks.length) {
    index++;
    showChunk();
    return;
  }
  clearTimeout(previewTimer);
  stop();
  finishTrackUI();
  const accuracy = renderMemoryResults(session, runStats.reviews, runStats.milliseconds);
  const finish = { score: accuracy, time: Math.round(runStats.milliseconds), date: Date.now() };
  const message = "Track complete. Review your answers.";
  status(message);
  byId("results-status").textContent = "";
  byId("results-status").classList.remove("error");
  showResults();
  recordFinish(session, runStats, finish, message);
}

function rememberMistake(answers) {
  const { lyric: expected, start, end } = chunk();
  runStats.mistakes.push({ index, start, end, expected, answers });
}

function advance() {
  stop();
  for (const animation of lyric.getAnimations()) animation.cancel();
  if (!clipStats.mistake) {
    runStats.clean++;
    runStats.streak++;
  } else rememberMistake(clipStats.wrongAnswers);
  const cleanBonus = 15 * Math.min(runStats.streak, 5);
  const tempoBonus = clipStats.timingOpen && clipStats.early ? 25 : 0;
  const points = 100 + cleanBonus + tempoBonus;
  runStats.score += points;
  runStats.characters += expected.length;
  runStats.milliseconds += Math.max(1, clipStats.matchedAt - clipStats.started);
  const bonuses = [];
  if (cleanBonus) bonuses.push(`+${cleanBonus} clean streak`);
  if (tempoBonus) bonuses.push(`+${tempoBonus} before the pause`);
  const award = document.createElement("span");
  award.className = "reward-award";
  const earned = document.createElement("strong");
  earned.textContent = `+${number.format(points)}`;
  award.append(earned, " pts");
  const breakdown = document.createElement("span");
  breakdown.className = "reward-breakdown";
  breakdown.textContent = bonuses.join(" · ");
  reward.replaceChildren(award, breakdown);
  const awardAnimation = animateFeedback(earned, [
    { transform: "translateY(14px) scale(.62) rotate(-8deg)", opacity: .35, filter: "blur(2px)" },
    { transform: "translateY(-4px) scale(1.23) rotate(3deg)", opacity: 1, filter: "blur(0)", offset: .48 },
    { transform: "translateY(0) scale(1) rotate(0)", opacity: 1, filter: "blur(0)" }
  ], 520);
  animateFeedback(breakdown, [
    { transform: "translateY(5px)", opacity: 0 },
    { transform: "translateY(5px)", opacity: 0, offset: .24 },
    { transform: "translateY(0)", opacity: 1 }
  ], 420);
  animateFeedback(byId("score"), [
    { transform: "scale(1.52)", color: "var(--success)" },
    { transform: "scale(1)", color: "var(--accent)" }
  ], 680);
  renderStats();
  if (session.race) publishRaceProgress(index + 1, runStats.score);
  if (index + 1 < session.chunks.length) {
    index++;
    showChunk();
    return;
  }
  finishTrackUI();
  const finish = { score: runStats.score, time: Math.round(performance.now() - runStats.started), date: Date.now() };
  const result = `Finished in ${finishTime(finish.time)} with ${number.format(finish.score)} points.`;
  status(result);
  if (session.race) {
    byId("race-finish").hidden = false;
    byId("race-standings-title").focus();
    return;
  }
  byId("results-track").textContent = `${session.title} · ${difficulties[session.difficulty].label}`;
  byId("results-score").textContent = number.format(finish.score);
  byId("results-misses").textContent = number.format(runStats.misses);
  byId("results-accuracy").textContent = percentage.format(1 - runStats.misses / runStats.inputs);
  byId("results-wpm").textContent = `${byId("wpm-value").textContent} WPM`;
  byId("results-time").textContent = finishTime(finish.time);
  byId("results-clean").textContent = `${runStats.clean} / ${session.chunks.length}`;
  byId("results-status").textContent = "";
  byId("results-status").classList.remove("error");
  const track = session;
  const stats = runStats;
  if (awardAnimation) {
    awardAnimation.finished.then(() => {
      if (session === track && runStats === stats && !stats.resultsShown) showResults();
    }).catch(() => {});
  } else showResults();
  recordFinish(track, stats, finish, result);
}

function finishTrackUI() {
  complete = true;
  cue.classList.remove("correcting");
  lyric.hidden = false;
  lyric.classList.add("complete");
  lyric.removeAttribute("aria-label");
  lyric.textContent = "Track complete";
  upcoming.hidden = recallPrompt.hidden = recallSubmit.hidden = true;
  typing.value = "";
  transcript.textContent = "";
  typing.disabled = play.disabled = true;
  replay.disabled = false;
  replay.querySelector(".replay-label").textContent = "View results";
  replay.querySelector("kbd").hidden = true;
  if (!session.race) replay.focus();
  renderProgress();
}

function showResults() {
  runStats.resultsShown = true;
  byId("practice-results").hidden = recallMode();
  byId("memory-results").hidden = !recallMode();
  byId("results-score-label").textContent = recallMode() ? "Word accuracy" : "Score";
  results.showModal();
  byId("results-title").focus();
}

function countInput(input) {
  const previous = clipStats.input;
  let start = 0;
  while (start < previous.length && start < input.length && previous[start] === input[start]) start++;
  let before = previous.length;
  let end = input.length;
  // Ignore unchanged text on either side of an edit, including text shifted by Backspace.
  while (before > start && end > start && previous[before - 1] === input[end - 1]) {
    before--;
    end--;
  }
  for (let position = start; position < end; position++) {
    runStats.inputs++;
    if (input[position] !== expected[position]) runStats.misses++;
  }
  clipStats.input = input;
}

async function typed() {
  if (!session || complete) return;
  if (recallMode()) {
    showTranscript(typing.value.length);
    return;
  }
  const change = ++revision;
  const now = performance.now();
  clipStats.started ??= now;
  const segments = Array.from(segmenter.segment(typing.value));
  const input = segments.map(({ segment }) => segment.normalize("NFC"));
  const previousLength = clipStats.input.length;
  countInput(input);
  let prefix = 0;
  while (prefix < input.length && prefix < expected.length && input[prefix] === expected[prefix]) prefix++;
  const mistake = prefix < input.length;
  clipStats.prefix = prefix;
  showTranscript(segments[prefix]?.index ?? typing.value.length);
  paintLyric(prefix, mistake);
  if (mistake) {
    clipStats.mistake = true;
    if (clipStats.wrongAnswer === undefined || input.length >= previousLength) {
      clipStats.wrongAnswer = typing.value;
    }
    runStats.streak = 0;
    if (typing.getAttribute("aria-invalid") !== "true") {
      animateFeedback(lyric, [
        { transform: "translateX(0)" },
        { transform: "translateX(-11px)", offset: .16 },
        { transform: "translateX(8px)", offset: .34 },
        { transform: "translateX(-4px)", offset: .55 },
        { transform: "translateX(0)" }
      ], 430);
    }
  } else if (clipStats.wrongAnswer !== undefined) {
    clipStats.wrongAnswers.push(clipStats.wrongAnswer);
    clipStats.wrongAnswer = undefined;
  }
  typing.setAttribute("aria-invalid", String(mistake));
  renderStats(true);
  if (session.race) setRacePosition(prefix / expected.length);
  if (mistake) {
    status(prefix === expected.length ? "Remove the extra characters to continue." : "Press Backspace to fix the first mismatch.", true);
    return;
  }
  if (prefix !== expected.length) {
    status(heard ? "Clip paused. Finish the lyric to continue." : source ? "Listening… you can type while the clip plays." : "Play the clip to hear the current lyric.");
    return;
  }
  try {
    const early = clipStats.timingOpen && Boolean(source) && elapsed() < clipLength();
    const matches = await host("check", { expected: expected.join(""), typed: typing.value });
    if (change !== revision || !matches) return;
    clipStats.early = early;
    clipStats.matchedAt = now;
    advance();
  } catch (error) {
    if (change === revision) status(error.message, true);
  }
}

function songIsReadOnly(song) {
  return Boolean(song?.contentHash || song?.bundleExported);
}

function withSongWrites(task) {
  return navigator.locks.request("molo-typer-song-library", task);
}

function updateSetup() {
  const readOnly = songIsReadOnly(editingSong);
  saveLrc.textContent = isLyricsfile(editorLyrics.value) ? "Save & export Lyricsfile" : "Save & export LRC";
  save.disabled = saveLrc.disabled = busy || readOnly || !(editingSong || audioFile) ||
    !editorLyrics.value.trim() || !songName.value.trim();
  stampLine.disabled = busy || readOnly || !Number.isFinite(editorAudio.duration);
  editorBack.disabled = busy;
  editorLyrics.disabled = editorLanguages.disabled = byId("editor-open-details").disabled = busy || readOnly;
  difficultyField.disabled = busy;
  song.disabled = lrc.disabled = cover.disabled = removeCover.disabled = songName.disabled = artistName.disabled = busy;
  byId("change").disabled = byId("library-add").disabled = byId("open-manager").disabled = byId("library-history").disabled = busy;
  byId("listen-play-track").disabled = byId("listen-back").disabled = busy;
  for (const button of library.querySelectorAll("button")) button.disabled = busy;
  importBundles.disabled = managerBack.disabled = byId("manager-add").disabled = busy;
  updateManagerSelection();
  document.dispatchEvent(new Event("editorstatechange"));
}

async function prepareTrack(audio, lyrics, { validate = false, copyAudio = false, allowUntimed = false } = {}) {
  const [audioBytes, text] = await Promise.all([audio.arrayBuffer(), lyrics.text()]);
  // Web Audio takes ownership of the buffer, so copy it first when importing a song.
  const audioCopy = copyAudio ? new Blob([audioBytes], { type: "audio/mpeg" }) : undefined;
  const [buffer, cues] = await Promise.all([
    context.decodeAudioData(audioBytes)
      .catch(() => { throw new Error("This MP3 couldn’t be opened. Choose another MP3 file."); }),
    host("parse", { text, validate })
  ]);
  if (!cues.length && !allowUntimed) throw new Error("No timed lyrics found. Use lines like [00:12.50]Your lyric.");
  if (cues.some(({ start }) => start >= buffer.duration)) {
    throw new Error("A lyric timestamp is after the audio ends. Check that the files match.");
  }
  const chunks = cues.map((cue) => ({ ...cue, end: Math.min(cue.end ?? buffer.duration, buffer.duration) }));
  return { buffer, chunks, audioCopy };
}

function analyzeTempo(buffer) {
  return new Promise((resolve) => {
    let worker;
    try {
      worker = new Worker("/tempo.js");
    } catch {
      resolve(null);
      return;
    }
    const timeout = setTimeout(() => finish(null), 5000);
    function finish(bpm) {
      clearTimeout(timeout);
      worker.terminate();
      resolve(bpm);
    }
    worker.onmessage = ({ data }) => finish(data);
    worker.onerror = (event) => {
      event.preventDefault();
      finish(null);
    };
    const start = buffer.duration > 70 ? 10 * buffer.sampleRate : 0;
    const samples = buffer.getChannelData(0).slice(start, start + 60 * buffer.sampleRate);
    worker.postMessage({ samples, sampleRate: buffer.sampleRate }, [samples.buffer]);
  });
}

async function updateTrackTempo(track, buffer) {
  const bpm = await analyzeTempo(buffer);
  if (session === track) byId("track-bpm").textContent = bpmLabel(bpm);
  try {
    const saved = await withSongWrites(() => libraryRequest("readwrite", (store) => {
      const request = store.get(track.id);
      request.onsuccess = () => {
        if (request.result && !songIsReadOnly(request.result)) store.put({ ...request.result, bpm });
      };
      return request;
    }));
    const entry = savedSongs.find((song) => song.id === track.id);
    if (!saved || !entry || songIsReadOnly(saved) || songIsReadOnly(entry)) return;
    entry.bpm = bpm;
    renderLibrary();
  } catch {
    // Playback and the on-screen estimate remain usable if local storage is unavailable.
  }
}

async function runSetup(message, task, report = sourceStatus) {
  if (busy) return;
  busy = true;
  updateSetup();
  report(message);
  try {
    await task();
  } catch (error) {
    report(error.message, true);
  } finally {
    busy = false;
    updateSetup();
  }
}

function choosePlayMode(entry, report) {
  if (!entry || busy || modePicker.open) return;
  pendingPlay = { entry, report };
  byId("play-modes-track").textContent = entry.title;
  modePicker.showModal();
}

async function prepareSession({ id, audio, lyrics, title, artist, bpm, cover: artwork }, difficulty, mode) {
  const { buffer, chunks: original } = await prepareTrack(audio, lyrics);
  const target = difficulties[difficulty].target;
  const chunks = original.map((cue) => {
    const lyric = target ? target(cue.lyric) : cue.lyric;
    if (!isRecallMode(mode)) return { ...cue, lyric, sourceLyric: cue.lyric };
    const length = characters(lyric).filter((character) => !/^\s+$/u.test(character)).length;
    return { ...cue, lyric, recallSeconds: recallDuration(length) };
  }).filter((cue) => cue.lyric);
  if (!chunks.length) throw new Error("This track has no lyrics to type in this mode. Choose Hard to play it.");
  return { id, title, artist, bpm, artwork, buffer, chunks, difficulty, mode };
}

function openPreparedTrack(track) {
  session = track;
  const { title, artist, bpm, artwork, buffer, mode } = track;
  byId("session").classList.toggle("race-session", Boolean(track.race));
  byId("session").classList.toggle("memory-session", mode === "memory");
  byId("session").classList.toggle("recall-session", recallMode());
  byId("session-title").textContent = track.race ? "Multiplayer race" : playModes[mode].title;
  byId("session-detail").textContent = track.race ? "Type each lyric to advance." : playModes[mode].detail;
  byId("practice-scoreboard").hidden = recallMode();
  byId("best-label").parentElement.hidden = Boolean(track.race);
  byId("race-standings").hidden = !track.race;
  byId("race-finish").hidden = true;
  replay.hidden = Boolean(track.race);
  gameProgress.max = buffer.duration;
  byId("track-title").textContent = title;
  byId("track-title").title = title;
  byId("track-artist").textContent = artist || "Local audio";
  byId("track-bpm").textContent = bpmLabel(bpm);
  const artworkSlot = byId("track-cover");
  artworkSlot.replaceChildren(...(artwork ? [coverImage(artwork)] : []));
  artworkSlot.hidden = !artwork;
  showPage("session");
  resetRun();
  if (bpm === undefined && !track.race) updateTrackTempo(track, buffer);
}

function openTrack(entry, mode, report) {
  const difficulty = selectedDifficulty();
  context.resume().catch(() => {});
  return runSetup("Opening track…", async () => {
    openPreparedTrack(await prepareSession(entry, difficulty, mode));
  }, report);
}

function libraryStatus(message, error = false) {
  const element = byId("library-status");
  element.textContent = message;
  element.classList.toggle("error", error);
}

function managerStatus(message, error = false) {
  const element = byId("manager-status");
  element.textContent = message;
  element.classList.toggle("error", error);
}

function updateManagerSelection() {
  const count = selectedSongs.size;
  selectAllSongs.checked = count > 0 && count === savedSongs.length;
  selectAllSongs.indeterminate = count > 0 && count < savedSongs.length;
  selectAllSongs.disabled = busy || !savedSongs.length;
  exportBundle.disabled = deleteSongs.disabled = busy || !count;
  exportBundle.textContent = count ? `Export ${number.format(count)} ${count === 1 ? "song" : "songs"}` : "Export selected";
  byId("bundle-export-note").hidden = !savedSongs.some((entry) => selectedSongs.has(entry.id) && !songIsReadOnly(entry));
  for (const checkbox of managerSongs.querySelectorAll("input")) {
    checkbox.checked = selectedSongs.has(Number(checkbox.value));
    checkbox.disabled = busy;
  }
  for (const button of managerSongs.querySelectorAll("button")) button.disabled = busy;
}

function renderLibraryManager() {
  const songs = [...savedSongs].sort((a, b) => (b.addedAt ?? -1) - (a.addedAt ?? -1));
  managerSongs.replaceChildren(...songs.map((entry) => {
    const row = document.createElement("tr");
    const pick = row.insertCell();
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = entry.id;
    checkbox.setAttribute("aria-label", `Select ${entry.title} by ${entry.artist}`);
    pick.append(checkbox);
    const track = row.insertCell();
    const cover = document.createElement("div");
    cover.className = "cover-slot";
    if (entry.cover) cover.append(coverImage(entry.cover));
    const details = document.createElement("div");
    details.className = "manager-track";
    details.dir = "auto";
    const title = document.createElement("strong");
    title.textContent = entry.title;
    const artist = document.createElement("span");
    artist.textContent = entry.artist;
    details.append(title, artist);
    const languageLabel = songLyricLanguages(entry);
    if (languageLabel) details.append(languageLabel);
    const song = document.createElement("div");
    song.className = "manager-song";
    song.append(cover, details);
    track.append(song);
    const date = row.insertCell();
    date.className = "manager-date";
    if (entry.addedAt === undefined) {
      date.textContent = "Unknown";
    } else {
      const time = document.createElement("time");
      time.dateTime = new Date(entry.addedAt).toISOString();
      time.textContent = addedDate.format(entry.addedAt);
      date.append(time);
    }
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "secondary";
    edit.textContent = "Edit lyrics";
    if (songIsReadOnly(entry)) {
      const locked = document.createElement("span");
      locked.className = "bundle-lock";
      locked.textContent = "Bundle · read only";
      if (entry.contentHash) locked.title = `Song SHA-256 ${entry.contentHash}`;
      row.insertCell().append(locked);
      return row;
    }
    edit.setAttribute("aria-label", `Edit lyrics for ${entry.title} by ${entry.artist}`);
    edit.addEventListener("click", () => openEditor("library-manager", entry));
    row.insertCell().append(edit);
    return row;
  }));
  byId("manager-table").hidden = !songs.length;
  byId("manager-empty").hidden = Boolean(songs.length);
  updateManagerSelection();
}

function exportSelectedSongs() {
  const ids = savedSongs.filter(({ id }) => selectedSongs.has(id)).map(({ id }) => id);
  if (!ids.length) return;
  const suggestedName = `molo-typer-${ids.length}-${ids.length === 1 ? "song" : "songs"}.molobundle`;
  return runSetup("Choose where to save the bundle…", async () => {
    let destination;
    try {
      destination = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description: "Molo Typer song bundle", accept: { "application/x-molo-typer-bundle": [".molobundle"] } }],
        excludeAcceptAllOption: true
      });
    } catch (error) {
      if (error.name !== "AbortError") throw error;
      managerStatus("Export canceled.");
      return;
    }

    await withSongWrites(async () => {
      const entries = await libraryRequest("readonly", (store) => store.getAll());
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      const songs = ids.map((id) => byId.get(id));
      if (songs.some((entry) => !entry)) throw new Error("A selected song was removed. Refresh the library and select the songs again.");

      managerStatus("Compressing bundle…");
      const bundle = await makeSongBundle(songs);
      managerStatus("Saving bundle…");
      try {
        await bundle.stream().pipeTo(await destination.createWritable());
      } catch {
        throw new Error("The bundle couldn’t be saved. Choose a writable folder and try again.");
      }

      const newlyLocked = songs.filter((entry) => !songIsReadOnly(entry));
      if (newlyLocked.length) {
        try {
          await libraryRequest("readwrite", (store) => {
            for (const entry of newlyLocked) store.put({ ...entry, bundleExported: true });
          });
        } catch {
          throw new Error(`Saved “${destination.name}”, but the library couldn’t lock the songs. Free up disk space and export again.`);
        }
        const locked = new Set(newlyLocked.map(({ id }) => id));
        for (const entry of savedSongs) {
          if (locked.has(entry.id)) entry.bundleExported = true;
        }
        if (locked.has(editingSong?.id)) editingSong.bundleExported = true;
        renderLibraryManager();
      }
      managerStatus(`Saved “${destination.name}”. The songs are read only in your library.`);
    });
  }, managerStatus);
}

function importSelectedBundles() {
  const files = [...importBundles.files];
  if (!files.length) return;
  importBundles.value = "";
  return runSetup("Reading bundles…", async () => {
    const songs = new Map();
    const recorded = new Set(savedSongs.map(({ contentHash }) => contentHash));
    for (const file of files) {
      for (const entry of await readSongBundle(file)) {
        if (recorded.has(entry.contentHash) || songs.has(entry.contentHash)) continue;
        try {
          await prepareTrack(entry.audio, entry.lyrics);
        } catch (error) {
          throw new Error(`“${entry.title}” in “${file.name}” couldn’t be imported. ${error.message}`);
        }
        songs.set(entry.contentHash, entry);
      }
    }
    let count = 0;
    try {
      await libraryRequest("readwrite", (store) => {
        for (const entry of songs.values()) {
          const existing = store.index("contentHash").getKey(entry.contentHash);
          existing.onsuccess = () => {
            if (existing.result === undefined) {
              store.add(entry);
              count++;
            }
          };
        }
      });
    } catch {
      throw new Error("The bundles couldn’t be saved. Check your available disk space and try again.");
    }
    selectedSongs.clear();
    const refreshed = await refreshLibrary();
    const imported = count ? `Imported ${number.format(count)} ${count === 1 ? "song" : "songs"}.`
      : "These bundle songs are already in your library.";
    managerStatus(refreshed ? imported : `${imported} Reopen the app to refresh the library.`, !refreshed);
  }, managerStatus);
}

function deleteSelectedSongs() {
  const ids = new Set(selectedSongs);
  if (!ids.size) return;
  return runSetup("Deleting songs…", async () => {
    await withSongWrites(() => libraryRequest("readwrite", (store) => {
      for (const id of ids) store.delete(id);
    }));
    savedSongs = savedSongs.filter(({ id }) => !ids.has(id));
    for (const id of ids) {
      selectedSongs.delete(id);
      leaderboardRecords.delete(id);
    }
    renderLibrary();
    renderLibraryManager();

    const message = `Deleted ${number.format(ids.size)} ${ids.size === 1 ? "song" : "songs"}.`;
    try {
      await libraryRequest("readwrite", (store, transaction) => {
        const history = transaction.objectStore("history");
        for (const id of ids) {
          store.delete(id);
          deleteHistoryEntries(history, id);
        }
      }, "scores", ["history"]);
    } catch {
      managerStatus(`${message} Score and history cleanup couldn’t be completed.`, true);
      return;
    }
    managerStatus(message);
  }, managerStatus);
}

function listenStatus(message, error = false) {
  const element = byId("listen-status");
  element.textContent = message;
  element.classList.toggle("error", error);
}

function renderListenPlayer() {
  const duration = listenAudio.duration;
  const seekable = Boolean(listening && Number.isFinite(duration) && duration > 0 && !listenAudio.error);
  const position = seekable ? listenAudio.currentTime : 0;
  listenSeek.disabled = listenRewind.disabled = listenForward.disabled = !seekable;
  listenSeek.max = listenProgress.max = seekable ? duration : 1;
  listenSeek.value = listenProgress.value = position;
  listenSeek.setAttribute("aria-valuetext", renderSongTime("listen", position, seekable ? duration : undefined));
  const playing = Boolean(listening && !listenAudio.paused && !listenAudio.ended);
  listenToggle.disabled = !listening || Boolean(listenAudio.error);
  listenToggle.classList.toggle("playing", playing);
  listenToggle.setAttribute("aria-label", playing ? "Pause song" : listenAudio.ended ? "Replay song" : "Play song");
  const singleTrack = !listening || savedSongs.length < 2;
  listenPrevious.disabled = listenNext.disabled = busy || singleTrack;
}

async function toggleCompactPlayer() {
  if (busy || listenCompact.disabled || !listening) return;
  const enabled = listenCompact.getAttribute("aria-pressed") !== "true";
  listenCompact.disabled = true;
  try {
    await host("compact_player", { enabled });
    byId("listen").classList.toggle("compact-player", enabled);
    listenCompact.setAttribute("aria-pressed", String(enabled));
    listenCompact.textContent = enabled ? "Full player" : "Mini player";
    listenPrevious.hidden = listenNext.hidden = !enabled;
    byId("topbar").hidden = enabled;
    window.scrollTo(0, 0);
  } catch {
    listenStatus("The window couldn’t change size.", true);
  } finally {
    listenCompact.disabled = false;
    listenCompact.focus({ preventScroll: true });
  }
}

function stepListening(step) {
  if (busy || !listening || savedSongs.length < 2) return;
  const index = savedSongs.findIndex(({ id }) => id === listening.id);
  const next = (index + step + savedSongs.length) % savedSongs.length;
  openListen(savedSongs[next], { autoplay: !listenAudio.paused || listenAudio.ended });
}

function seekListen(position) {
  if (listenSeek.disabled) return;
  listenAudio.currentTime = Math.max(0, Math.min(position, listenAudio.duration));
  listenBrowse = null;
  renderListenPlayer();
  updateListenCue(false);
}

async function playListening() {
  const entry = listening;
  try {
    await listenAudio.play();
  } catch {
    if (listening === entry && !listenAudio.error) listenStatus("Press Play to listen.");
  }
}

function stopListening() {
  if (!listenUrl) return;
  listenAudio.pause();
  listenAudio.removeAttribute("src");
  listenAudio.load();
  URL.revokeObjectURL(listenUrl);
  listenUrl = listening = undefined;
  cancelAnimationFrame(listenFrame);
  listenFrame = 0;
  listenCues = [];
  listenBrowse = null;
  listenWindow = { anchor: null, key: "" };
  listenWheel = { delta: 0, at: 0 };
  listenLyrics.replaceChildren();
  listenFollow.hidden = true;
  byId("listen-cover").replaceChildren();
  renderListenPlayer();
}

function latestListenCue(time) {
  let low = 0;
  let high = listenCues.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (listenCues[mid].start <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

function lyricNodes(cue) {
  if (!cue.words?.length) return [document.createTextNode(cue.lyric)];
  return cue.words.map(({ text }) => {
    const word = document.createElement("span");
    word.textContent = text;
    return word;
  });
}

function highlightWords(nodes, cue, time) {
  cue.words?.forEach(({ start, end }, index) => {
    nodes[index]?.classList.toggle("sung-word", time >= start && time < (end ?? cue.end ?? Infinity));
  });
}

function updateListenCue(motion = true) {
  if (!listening || !listenCues.length) return;
  const time = listenAudio.currentTime;
  const latest = latestListenCue(time);
  let active = listenAudio.ended ? -1 : latest;
  while (active >= 0 && listenCues[active].end !== null && listenCues[active].end <= time) active--;
  const center = listenBrowse ?? active;
  const anchor = center >= 0 ? center : latest + 1;
  const indices = center >= 0
    ? [center - 1, center, center + 1, center + 2]
    : [latest, -1, latest + 1, latest + 2];
  const key = `${indices.join(",")}:${active}:${listenBrowse !== null}`;
  const highlight = () => {
    for (const row of listenLyrics.children) {
      const cue = listenCues[row.dataset.cue];
      if (cue) highlightWords(row.firstElementChild.children, cue, listenAudio.ended ? -1 : time);
    }
  };
  highlight();
  if (listenWindow.key === key) return;
  const direction = listenWindow.anchor === null ? 0 : anchor - listenWindow.anchor;
  const slide = motion && Math.abs(direction) === 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const existing = new Map(Array.from(listenLyrics.children, (row) => [row.dataset.cue, row]));
  const before = new Map();
  for (const row of existing.values()) {
    if (slide) before.set(row, row.getBoundingClientRect().top);
    for (const animation of row.getAnimations()) animation.cancel();
  }

  const focused = document.activeElement;
  const focusInLyrics = listenLyrics.contains(focused);
  const rows = indices.map((index, slot) => {
    const cue = listenCues[index];
    const cueKey = cue ? String(index) : `blank-${slot}`;
    let row = existing.get(cueKey);
    if (!row) {
      row = document.createElement("li");
      row.dataset.cue = cueKey;
      if (cue) {
        const jump = document.createElement("button");
        jump.type = "button";
        jump.replaceChildren(...lyricNodes(cue));
        jump.classList.toggle("word-synced", Boolean(cue.words?.length));
        jump.dir = "auto";
        jump.addEventListener("click", () => seekListen(cue.start));
        row.append(jump);
      } else {
        row.setAttribute("aria-hidden", "true");
      }
    }
    existing.delete(cueKey);
    row.classList.toggle("listen-center", slot === 1);
    const jump = row.firstElementChild;
    if (jump && index === active) jump.setAttribute("aria-current", "true");
    else jump?.removeAttribute("aria-current");
    if (listenLyrics.children[slot] !== row) listenLyrics.insertBefore(row, listenLyrics.children[slot] ?? null);
    return row;
  });
  for (const row of existing.values()) row.remove();
  if (focusInLyrics && document.activeElement !== focused) {
    (focused.isConnected ? focused : listenLyricView).focus({ preventScroll: true });
  }
  if (slide) {
    const moves = rows.filter((row) => row.firstElementChild).map((row) => [
      row, before.has(row) ? before.get(row) - row.getBoundingClientRect().top : direction * 11
    ]);
    for (const [row, shift] of moves) {
      row.animate([
        { transform: `translateY(${shift}px)`, opacity: before.has(row) ? 1 : .45 },
        { transform: "none", opacity: 1 }
      ], { duration: 185, easing: "cubic-bezier(.23, 1, .32, 1)" });
    }
  }
  listenWindow = { anchor, key };
  listenFollow.hidden = listenBrowse === null;
  listenLyrics.classList.toggle("browsing", listenBrowse !== null);
  highlight();
}

function browseListenLyrics(step, motion) {
  if (!listening || !listenCues.length) return;
  const current = listenBrowse ?? Math.max(0, latestListenCue(listenAudio.currentTime));
  const next = Math.max(0, Math.min(listenCues.length - 1, current + step));
  if (next === current) return;
  listenBrowse = next;
  updateListenCue(motion);
}

function tickListenLyrics() {
  listenFrame = 0;
  if (!listening || listenAudio.paused || listenAudio.ended) return;
  if (!listenAudio.seeking) updateListenCue();
  listenFrame = requestAnimationFrame(tickListenLyrics);
}

function openListen(entry, { autoplay = true } = {}) {
  const report = listening ? listenStatus : libraryStatus;
  return runSetup("Loading lyrics…", async () => {
    const text = await entry.lyrics.text();
    const { cues, plain } = isLyricsfile(text) ? await host("read_lyricsfile", { text })
      : { cues: await host("parse", { text }) };
    stopListening();
    listenCues = cues;
    listening = entry;
    listenUrl = URL.createObjectURL(entry.audio);
    listenLyrics.hidden = !listenCues.length;
    byId("listen-no-lyrics").hidden = Boolean(listenCues.length);
    byId("listen-no-lyrics").textContent = plain?.trim() || "No timed lyrics for this song.";
    byId("listen-title").textContent = entry.title;
    byId("listen-artist").textContent = entry.artist;
    const languages = lyricLanguageLabel(entry.lyricLanguages);
    byId("listen-languages").textContent = languages ? `Lyrics · ${languages}` : "";
    if (entry.cover) byId("listen-cover").append(coverImage(entry.cover));
    listenStatus("");
    listenAudio.src = listenUrl;
    libraryStatus("");
    if (byId("listen").hidden) showPage("listen");
    renderListenPlayer();
    updateListenCue();
    if (autoplay) playListening();
  }, report).finally(renderListenPlayer);
}

function openLibrary(storeName) {
  const songs = storeName === "songs";
  const name = songs ? "molo-typer-library" : "molo-typer-scores";
  if (!libraryConnections.has(name)) {
    libraryConnections.set(name, new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 2);
      let blocked = false;
      request.onupgradeneeded = ({ oldVersion }) => {
        const database = request.result;
        if (songs) {
          const store = oldVersion ? request.transaction.objectStore("songs")
            : database.createObjectStore("songs", { keyPath: "id", autoIncrement: true });
          store.createIndex("contentHash", "contentHash", { unique: true });
        } else {
          if (!oldVersion) database.createObjectStore("scores", { keyPath: "songId" });
          database.createObjectStore("history", { keyPath: "id", autoIncrement: true }).createIndex("songId", "songId");
        }
      };
      request.onblocked = () => {
        blocked = true;
        libraryConnections.delete(name);
        reject(new Error("Close any older Molo Typer windows, then try again."));
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          libraryConnections.delete(name);
        };
        if (blocked) database.close();
        else resolve(database);
      };
      request.onerror = () => {
        if (!blocked) libraryConnections.delete(name);
        reject(request.error);
      };
    }));
  }
  return libraryConnections.get(name);
}

async function libraryRequest(mode, action, storeName = "songs", additionalStores = []) {
  const database = await openLibrary(storeName);
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([storeName, ...additionalStores], mode);
    let request;
    try {
      request = action(transaction.objectStore(storeName), transaction);
    } catch (error) {
      transaction.abort();
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error ?? request?.error ?? new Error("The library change couldn’t be saved."));
  });
}

function renderLibrary() {
  const expanded = new Set(Array.from(library.querySelectorAll("details[open]"), (details) => details.dataset.song));
  const boardModes = new Map(Array.from(library.querySelectorAll(".leaderboards"), (details) =>
    [details.dataset.song, details.querySelector("select").value]));
  library.replaceChildren();
  const difficulty = selectedDifficulty();
  for (const entry of savedSongs) {
    const row = document.createElement("li");
    const trackRow = document.createElement("div");
    const info = document.createElement("div");
    const artwork = document.createElement("div");
    artwork.className = "cover-slot";
    if (entry.cover) artwork.append(coverImage(entry.cover));
    const title = document.createElement("strong");
    const artist = document.createElement("span");
    const best = document.createElement("span");
    const button = document.createElement("button");
    const listen = document.createElement("button");
    const actions = document.createElement("div");
    title.textContent = entry.title;
    artist.textContent = entry.bpm === undefined ? entry.artist : `${entry.artist} · ${bpmLabel(entry.bpm)}`;
    const record = leaderboardRecords.get(entry.id);
    const score = record?.best?.[difficulties[difficulty].key];
    best.className = "library-best";
    best.textContent = `Standard best · ${difficulties[difficulty].label} · ${score === undefined ? "—" : `${number.format(score)} pts`}`;
    info.className = "library-info";
    info.dir = "auto";
    info.append(title, artist, best);
    const languageLabel = songLyricLanguages(entry);
    if (languageLabel) info.append(languageLabel);
    button.type = "button";
    button.className = "primary";
    button.textContent = "Play";
    button.setAttribute("aria-label", `Play ${entry.title} by ${entry.artist}`);
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => choosePlayMode(entry, libraryStatus));
    listen.type = "button";
    listen.className = "secondary";
    listen.textContent = "Preview";
    listen.setAttribute("aria-label", `Preview ${entry.title} by ${entry.artist}`);
    listen.addEventListener("click", () => openListen(entry));
    actions.className = "library-actions";
    actions.append(listen, button);
    trackRow.className = "library-row";
    trackRow.append(artwork, info, actions);
    row.append(trackRow, renderLeaderboards(entry.id, record, difficulty, expanded.has(String(entry.id)), boardModes.get(String(entry.id))));
    library.append(row);
  }
  updateSetup();
}

function rankRuns(runs, byTime) {
  return [...runs].sort((a, b) => (byTime ? a.time - b.time || b.score - a.score :
    b.score - a.score || a.time - b.time) || a.date - b.date).slice(0, 5);
}

function leaderboardKey(mode, difficulty) {
  const key = difficulties[difficulty].key;
  return mode === "standard" ? key : `${mode}:${key}`;
}

function renderLeaderboards(id, record, difficulty, expanded, selectedMode = "standard") {
  const details = document.createElement("details");
  details.className = "leaderboards";
  details.dataset.song = id;
  details.open = expanded;
  const summary = document.createElement("summary");
  summary.textContent = "Leaderboards";
  const modePicker = document.createElement("select");
  modePicker.setAttribute("aria-label", "Leaderboard mode");
  for (const mode of Object.keys(playModes)) modePicker.add(new Option(modeName(mode), mode));
  modePicker.value = selectedMode;
  const content = document.createElement("div");
  const renderBoard = () => {
    const mode = modePicker.value;
    const runs = record?.runs?.[leaderboardKey(mode, difficulty)] ?? [];
    content.replaceChildren();
    if (runs.length) content.append(leaderboardGrid(runs, mode));
    else {
      const empty = document.createElement("p");
      empty.textContent = `Finish a ${modeName(mode)} run on ${difficulties[difficulty].label} to rank here.`;
      content.append(empty);
    }
    if (mode === "standard") appendPreviousBoards(content, record, difficulty);
  };
  modePicker.addEventListener("change", renderBoard);
  renderBoard();
  details.append(summary, modePicker, content);
  return details;
}

function appendPreviousBoards(container, record, difficulty) {
  const previousModes = {
    easy: [["easy", "Easy · original"]],
    normal: [["normal-v3", "Normal · included parentheses"], ["normal-v2", "Normal · wait for clip end"], ["normal", "Normal · original"]],
    hard: [["hard-v2", "Hard · wait for clip end"], ["hard", "Hard · original"]]
  };
  for (const [key, name] of previousModes[difficulty]) {
    const previousRuns = record?.runs?.[key] ?? [];
    const best = record?.best?.[key];
    if (!previousRuns.length && best === undefined) continue;
    const label = document.createElement("p");
    label.textContent = `Previous rules · ${name}${best === undefined ? "" : ` · Best ${number.format(best)} pts`}`;
    container.append(label);
    if (previousRuns.length) container.append(leaderboardGrid(previousRuns));
  }
}

function leaderboardGrid(runs, mode = "standard") {
  const boards = document.createElement("div");
  boards.className = "leaderboard-grid";
  for (const byTime of [false, true]) {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    const list = document.createElement("ol");
    heading.textContent = byTime ? "Fastest finish" : isRecallMode(mode) ? "Highest word accuracy" : "Highest score";
    for (const run of rankRuns(runs, byTime)) {
      const item = document.createElement("li");
      const score = isRecallMode(mode) ? percentage.format(run.score) : `${number.format(run.score)} pts`;
      const time = finishTime(run.time);
      const primary = document.createElement("strong");
      const secondary = document.createElement("span");
      primary.textContent = byTime ? time : score;
      secondary.textContent = byTime ? score : time;
      item.title = finishDate.format(run.date);
      item.append(primary, secondary);
      list.append(item);
    }
    section.append(heading, list);
    boards.append(section);
  }
  return boards;
}

async function refreshLibrary() {
  try {
    savedSongs = await libraryRequest("readonly", (store) => store.getAll());
    savedSongs.sort((first, second) => first.title.localeCompare(second.title) || first.artist.localeCompare(second.artist));
    libraryStatus(savedSongs.length ? "" : "Save an MP3 and LRC together to play them again here.");
    try {
      const records = await libraryRequest("readonly", (store) => store.getAll(), "scores");
      leaderboardRecords = new Map(records.map((record) => [record.songId, record]));
    } catch {
      libraryStatus("Saved songs are available, but their best scores couldn’t be loaded.", true);
    }
    renderLibrary();
    if (!byId("library-manager").hidden) renderLibraryManager();
    if (!byId("history").hidden) loadHistory();
    if (!byId("multiplayer").hidden) renderRaceSongOptions();
    return true;
  } catch {
    libraryStatus("Saved songs couldn’t be loaded.", true);
    return false;
  }
}

async function recordFinish(track, stats, finish, result) {
  try {
    const key = leaderboardKey(track.mode, track.difficulty);
    let previous;
    let updated;
    await libraryRequest("readwrite", (store, transaction) => {
      transaction.objectStore("history").add({
        ...finish, songId: track.id, title: track.title, mode: track.mode,
        difficulty: track.difficulty, mistakes: stats.mistakes
      });
      const request = store.get(track.id);
      request.onsuccess = () => {
        previous = request.result;
        const best = previous?.best ?? {};
        const runs = previous?.runs ?? {};
        const candidates = [...(runs[key] ?? []), finish];
        const ranked = [...new Set([...rankRuns(candidates, false), ...rankRuns(candidates, true)])];
        updated = {
          songId: track.id,
          best: { ...best, [key]: Math.max(finish.score, best[key] ?? 0) },
          runs: { ...runs, [key]: ranked }
        };
        store.put(updated);
      };
      return request;
    }, "scores", ["history"]);
    const personalBest = finish.score > (previous?.best?.[key] ?? -Infinity);
    const fastest = rankRuns(previous?.runs?.[key] ?? [], true)[0];
    const personalFastest = !fastest || finish.time < fastest.time;
    leaderboardRecords.set(track.id, updated);
    renderLibrary();
    if (!byId("history").hidden) loadHistory();
    if (session === track) {
      if (!isRecallMode(track.mode)) renderStats(!complete);
      if (complete && runStats === stats && (personalBest || personalFastest)) {
        const scoreLabel = isRecallMode(track.mode) ? "best word accuracy" : "best score";
        const summary = personalBest && personalFastest ? `${scoreLabel} and fastest finish` : personalBest ? scoreLabel : "fastest finish";
        const record = `New ${modeName(track.mode)} · ${difficulties[track.difficulty].label} ${summary}!`;
        status(`${result} ${record}`);
        byId("results-status").textContent = record;
      }
    }
  } catch {
    if (session === track && complete && runStats === stats) {
      const message = "This run couldn’t be saved.";
      status(`${result} ${message}`, true);
      byId("results-status").textContent = message;
      byId("results-status").classList.add("error");
    }
  }
}

function setEditorAudio(audio) {
  editorAudio.pause();
  if (editorAudioUrl) URL.revokeObjectURL(editorAudioUrl);
  editorAudioUrl = audio ? URL.createObjectURL(audio) : undefined;
  if (editorAudioUrl) editorAudio.src = editorAudioUrl;
  else editorAudio.removeAttribute("src");
  editorAudio.load();
  editorAudio.playbackRate = Number(byId("editor-speed").value);
  editorAudio.dispatchEvent(new CustomEvent("editoraudiochange", { detail: audio }));
}

function resetEditor() {
  byId("files").reset();
  audioFile = editingSong = undefined;
  editorDirty = false;
  loadedLyrics = "";
  setEditorAudio();
  setCover(undefined);
  delete songName.dataset.autofill;
  delete artistName.dataset.autofill;
  editorLanguages.setCustomValidity("");
  showEditorStage("start");
  sourceStatus("");
}

function songLyricLanguages(entry) {
  const languages = lyricLanguageLabel(entry.lyricLanguages);
  if (!languages) return;
  const label = document.createElement("span");
  label.textContent = `Lyrics · ${languages}`;
  return label;
}

function showEditorStage(stage) {
  const stages = ["start", "saved", "workspace"];
  const setup = byId("setup");
  setup.dataset.stage = stage;
  for (const id of stages) byId(`editor-${id}`).hidden = id !== stage;
  byId("editor-open-details").hidden = stage !== "workspace";
  byId("editor-resume").hidden = songIsReadOnly(editingSong) || !(audioFile || editingSong);
  byId("editor-draft-name").textContent = editingSong?.title ?? songName.value;
  editorBack.textContent = stage === "start" ? "Back" : "Editor start";
  byId("setup-title").focus({ preventScroll: true });
}

function openEditor(from, entry) {
  if (busy || songIsReadOnly(entry)) return;
  const switching = entry && editingSong?.id !== entry.id;
  if (switching && editorDirty && !window.confirm("Discard your unsaved changes?")) return;
  if (switching) resetEditor();
  editorReturn = from;
  showPage("setup");
  if (entry) {
    editingSong = entry;
    if (switching) {
      songName.value = entry.title;
      artistName.value = entry.artist === "Unknown artist" ? "" : entry.artist;
      setCover(entry.cover);
    }
    showEditorStage("workspace");
  } else showEditorStage("start");
  updateSetup();
  if (!entry || !switching) return;
  editorLanguages.value = normalizeLyricLanguages(entry.lyricLanguages).join(", ");
  setEditorAudio(entry.audio);
  return runSetup("Opening saved lyrics…", async () => {
    loadedLyrics = editorLyrics.value = await entry.lyrics.text();
    sourceStatus("");
  });
}

function saveSong(exportLyrics) {
  if (save.disabled || songIsReadOnly(editingSong)) return;
  const title = songName.value.trim();
  const artist = artistName.value.trim() || "Unknown artist";
  const requested = editorLanguages.value.split(",").map((value) => value.trim()).filter(Boolean);
  const lyricLanguages = normalizeLyricLanguages(requested);
  if (requested.length > 12 || requested.some((value) => !normalizeLyricLanguages([value]).length)) {
    sourceStatus("Enter up to twelve language codes in Song details, such as en or fa.", true);
    return;
  }
  const lyrics = new Blob([editorLyrics.value], { type: "text/plain" });
  const yaml = isLyricsfile(editorLyrics.value);
  const label = yaml ? "Lyricsfile" : "LRC";
  const extension = yaml ? ".lyricsfile.yaml" : ".lrc";
  return runSetup("Checking audio and lyric timestamps…", async () => {
    const { buffer, audioCopy } = await prepareTrack(editingSong?.audio ?? audioFile, lyrics, {
      validate: true,
      copyAudio: !editingSong,
      allowUntimed: yaml
    });
    let destination;
    if (exportLyrics) {
      sourceStatus(`Choose where to save the ${label}…`);
      const filename = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "") || "lyrics";
      try {
        destination = await window.showSaveFilePicker({
          suggestedName: `${filename}${extension}`,
          types: [{ description: label, accept: yaml ? { "application/yaml": [extension] } : { "text/plain": [extension] } }],
          excludeAcceptAllOption: true
        });
      } catch (error) {
        if (error.name !== "AbortError") throw error;
        sourceStatus("Export canceled.");
        return;
      }
    }
    sourceStatus("Saving lyrics…");
    const entry = editingSong ? undefined : {
      audio: audioCopy,
      lyrics,
      lyricLanguages,
      cover: coverFile,
      title,
      artist,
      bpm: await analyzeTempo(buffer),
      addedAt: Date.now()
    };
    await withSongWrites(async () => {
      let original;
      if (editingSong) {
        original = await libraryRequest("readonly", (store) => store.get(editingSong.id));
        if (songIsReadOnly(original)) {
          editingSong = original;
          throw new Error("This song is read only because it belongs to a bundle.");
        }
        if (!original) throw new Error("This song was removed from your library.");
      }
      if (destination) {
        try {
          await lyrics.stream().pipeTo(await destination.createWritable());
        } catch {
          throw new Error(`The ${label} couldn’t be exported. Choose a writable folder and try again.`);
        }
      }
      try {
        await libraryRequest("readwrite", (store) => entry ? store.add(entry)
          : store.put({ ...original, title, artist, cover: coverFile, lyrics, lyricLanguages }));
      } catch {
        const prefix = destination ? `Exported “${destination.name}”. ` : "";
        throw new Error(`${prefix}The library couldn’t save this song. Check that it’s available and try again.`);
      }
    });
    const page = editingSong ? editorReturn : "song-library";
    resetEditor();
    const refreshed = await refreshLibrary();
    const message = `Saved “${title}” to your library.${destination ? ` Exported “${destination.name}”.` : ""}`;
    const report = page === "library-manager" ? managerStatus : libraryStatus;
    report(refreshed ? message : `${message} Reopen the app to refresh the library.`, !refreshed);
    showPage(page);
  });
}

function leavePractice(page) {
  leaveRace();
  clearTimeout(previewTimer);
  stop();
  session = undefined;
  revision++;
  typing.disabled = true;
  typing.value = "";
  transcript.textContent = "";
  byId("track-cover").replaceChildren();
  showPage(page);
}

function fillTrackNames(file) {
  for (const [field, value] of [[songName, file?.name.replace(/\.mp3$/i, "") ?? ""], [artistName, ""]]) {
    if (field.value.trim() && !("autofill" in field.dataset)) continue;
    field.value = value.slice(0, field.maxLength);
    field.dataset.autofill = "";
  }
  if (!file || !window.jsmediatags) return;
  new window.jsmediatags.Reader(file).setTagsToRead(["title", "artist"]).read({
    onSuccess: ({ tags }) => {
      if (audioFile !== file) return;
      for (const [field, value] of [[songName, tags.title], [artistName, tags.artist]]) {
        if (typeof value === "string" && value.trim() && "autofill" in field.dataset) {
          field.value = value.trim().slice(0, field.maxLength);
        }
      }
      updateSetup();
    },
    onError: () => {}
  });
}

function chooseAudio() {
  const file = song.files[0];
  if (!file) return;
  song.value = "";
  if (!file.name.toLowerCase().endsWith(".mp3")) {
    sourceStatus("Choose a file ending in .mp3.", true);
    return;
  }
  if (editorDirty && !window.confirm("Discard your unsaved changes and open a new song?")) return;
  resetEditor();
  audioFile = file;
  editorDirty = true;
  setEditorAudio(file);
  fillTrackNames(file);
  showEditorStage("workspace");
  sourceStatus("");
  updateSetup();
}

async function importLyrics() {
  const file = lrc.files[0];
  if (!file) return;
  lrc.value = "";
  const yaml = /\.lyricsfile\.ya?ml$/i.test(file.name);
  if (!yaml && !/\.(lrc|txt)$/i.test(file.name)) {
    sourceStatus("Choose a .lyricsfile.yaml, .lrc or .txt file.", true);
    return;
  }
  if (editorLyrics.value && editorLyrics.value !== loadedLyrics && !window.confirm("Replace the lyrics in the editor?")) return;
  let imported = false;
  await runSetup("Reading lyrics…", async () => {
    const text = await file.text();
    const parsed = yaml ? await host("read_lyricsfile", { text }) : undefined;
    editorLyrics.value = text;
    loadedLyrics = editorLyrics.value;
    editorDirty = true;
    imported = true;
    const metadata = parsed ? [parsed.language].filter(Boolean) : [...text.matchAll(/^\s*\[(?:la|lang|language):([^\]\r\n]+)\]/gim)]
      .flatMap(([, value]) => value.split(","));
    if (!editorLanguages.value.trim()) editorLanguages.value = normalizeLyricLanguages(metadata).join(", ");
    sourceStatus("");
  });
  if (!imported) return;
  if (yaml) {
    byId("editor-show-sync").click();
    byId("editor-preview-title").focus({ preventScroll: true });
  } else editorLyrics.focus({ preventScroll: true });
}

function resetReplay() {
  replay.querySelector(".replay-label").textContent = "Replay";
  replay.querySelector("kbd").hidden = false;
}

function restartClip() {
  if (!session) return;
  if (complete) {
    showResults();
    return;
  }
  if (clipStats.correcting) return;
  clipStats.timingOpen = false;
  stop();
  heard = false;
  offset = 0;
  playerState();
  typing.focus({ preventScroll: true });
  start();
}

play.addEventListener("click", () => {
  if (source) {
    clipStats.timingOpen = false;
    stop();
    status("Clip paused. Press Play to resume.");
  } else {
    typing.focus({ preventScroll: true });
    start();
  }
});
replay.addEventListener("click", restartClip);
recallSubmit.addEventListener("click", submitRecallLine);
modePicker.addEventListener("cancel", () => { pendingPlay = undefined; });
byId("cancel-play-modes").addEventListener("click", () => {
  pendingPlay = undefined;
  modePicker.close();
});
const modeButtons = Array.from(modePicker.querySelectorAll("[data-mode]"));
modePicker.addEventListener("keydown", (event) => {
  const enabledModes = modeButtons.filter((button) => !button.disabled);
  const active = enabledModes.indexOf(event.target);
  if (active === -1 || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
  event.preventDefault();
  const direction = event.key === "ArrowUp" ? -1 : 1;
  enabledModes[(active + direction + enabledModes.length) % enabledModes.length].focus();
});
for (const button of modeButtons) {
  button.addEventListener("click", async () => {
    if (!pendingPlay) return;
    const { entry, report } = pendingPlay;
    pendingPlay = undefined;
    modePicker.close();
    if (listening) listenAudio.pause();
    await openTrack(entry, button.dataset.mode, report);
    if (session) report("");
  });
}
byId("files").addEventListener("submit", (event) => {
  event.preventDefault();
  saveSong(event.submitter === saveLrc);
});
byId("change").addEventListener("click", () => leavePractice("menu"));
byId("pick-song").addEventListener("click", () => {
  results.close();
  leavePractice("song-library");
});
byId("try-again").addEventListener("click", () => {
  results.close();
  resetRun();
});
byId("listen-back").addEventListener("click", () => showPage("song-library"));
listenCompact.addEventListener("click", toggleCompactPlayer);
listenPrevious.addEventListener("click", () => stepListening(-1));
listenNext.addEventListener("click", () => stepListening(1));
byId("listen-play-track").addEventListener("click", () => {
  choosePlayMode(listening, listenStatus);
});
listenToggle.addEventListener("click", () => {
  if (listenAudio.paused || listenAudio.ended) playListening();
  else listenAudio.pause();
});
listenRewind.addEventListener("click", () => seekListen(listenAudio.currentTime - 10));
listenForward.addEventListener("click", () => seekListen(listenAudio.currentTime + 10));
listenSeek.addEventListener("input", () => seekListen(listenSeek.valueAsNumber));
listenSeek.addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp"].includes(event.key)) return;
  event.preventDefault();
  seekListen(listenAudio.currentTime + (event.key === "ArrowLeft" || event.key === "ArrowDown" ? -5 : 5));
});
listenVolume.addEventListener("input", () => { listenAudio.volume = listenVolume.valueAsNumber / 100; });
listenLyricView.addEventListener("wheel", (event) => {
  if (event.ctrlKey || !listenCues.length || !event.deltaY) return;
  event.preventDefault();
  const amount = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 80 : 1);
  if (event.timeStamp - listenWheel.at > 140 || Math.sign(amount) !== Math.sign(listenWheel.delta)) {
    listenWheel.delta = 0;
  }
  listenWheel.at = event.timeStamp;
  listenWheel.delta += amount;
  if (Math.abs(listenWheel.delta) >= 36) {
    browseListenLyrics(Math.sign(listenWheel.delta), true);
    listenWheel.delta = 0;
  }
}, { passive: false });
listenLyricView.addEventListener("keydown", (event) => {
  if (!["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(event.key)) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  const step = event.key.startsWith("Page") ? 4 : 1;
  browseListenLyrics(event.key.endsWith("Up") ? -step : step, false);
});
listenFollow.addEventListener("click", () => {
  listenBrowse = null;
  updateListenCue(false);
  listenLyricView.focus({ preventScroll: true });
});
for (const event of ["durationchange", "timeupdate", "seeked", "pause", "ended"]) {
  listenAudio.addEventListener(event, () => {
    renderListenPlayer();
    updateListenCue();
  });
}
listenAudio.addEventListener("error", () => {
  renderListenPlayer();
  if (listening) listenStatus("This audio file couldn’t be played.", true);
});
listenAudio.addEventListener("play", () => {
  renderListenPlayer();
  listenStatus("");
  if (!listenFrame) listenFrame = requestAnimationFrame(tickListenLyrics);
});
byId("open-library").addEventListener("click", () => showPage("song-library"));
byId("open-history").addEventListener("click", () => openHistory());
byId("library-history").addEventListener("click", () => openHistory());
byId("menu-manager").addEventListener("click", () => openManager("menu"));
byId("open-setup").addEventListener("click", () => openEditor("menu"));
byId("library-add").addEventListener("click", () => openEditor("song-library"));
byId("manager-add").addEventListener("click", () => openEditor("library-manager"));
editorBack.addEventListener("click", () => {
  if (byId("setup").dataset.stage === "start") showPage(editorReturn);
  else {
    editorAudio.pause();
    showEditorStage("start");
    sourceStatus("");
  }
});
byId("editor-local").addEventListener("click", () => song.click());
byId("editor-existing").addEventListener("click", () => {
  const list = byId("editor-saved-songs");
  const editable = savedSongs.filter((entry) => !songIsReadOnly(entry));
  list.replaceChildren(...editable.map((entry) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "editor-choice";
    button.dir = "auto";
    const icon = document.createElement("span");
    icon.className = "editor-choice-icon saved";
    icon.setAttribute("aria-hidden", "true");
    if (entry.cover) icon.append(coverImage(entry.cover));
    const details = document.createElement("span");
    details.className = "editor-choice-label";
    const title = document.createElement("strong");
    title.textContent = entry.title;
    const artist = document.createElement("small");
    artist.textContent = entry.artist;
    details.append(title, artist);
    button.append(icon, details);
    button.addEventListener("click", () => openEditor(editorReturn, entry));
    item.append(button);
    return item;
  }));
  if (!editable.length) {
    const empty = document.createElement("li");
    empty.textContent = "No editable songs. Songs in bundles are read only.";
    list.append(empty);
  }
  showEditorStage("saved");
});
byId("setup").addEventListener("keydown", (event) => {
  const stage = byId("setup").dataset.stage;
  if ((stage !== "start" && stage !== "saved") || event.altKey || event.ctrlKey || event.metaKey ||
      !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const choices = [...byId(`editor-${stage}`).querySelectorAll(".editor-choice:not([hidden]):not(:disabled)")];
  if (!choices.length) return;
  event.preventDefault();
  const current = choices.indexOf(document.activeElement);
  let selected = event.key === "End" ? choices.length - 1 : 0;
  if (event.key === "ArrowDown") selected = (current + 1) % choices.length;
  if (event.key === "ArrowUp") selected = current <= 0 ? choices.length - 1 : current - 1;
  choices[selected].focus();
});
byId("editor-resume").addEventListener("click", () => showEditorStage("workspace"));
byId("editor-open-details").addEventListener("click", () => editorDetails.showModal());
byId("editor-close-details").addEventListener("click", () => editorDetails.close());
editorLanguages.addEventListener("input", () => {
  editorDirty = true;
  updateSetup();
});
byId("open-manager").addEventListener("click", () => openManager("song-library"));
managerBack.addEventListener("click", () => showPage(managerBack.dataset.page));
selectAllSongs.addEventListener("change", () => {
  selectedSongs.clear();
  if (selectAllSongs.checked) for (const { id } of savedSongs) selectedSongs.add(id);
  updateManagerSelection();
});
managerSongs.addEventListener("change", (event) => {
  const checkbox = event.target;
  if (checkbox.checked) selectedSongs.add(Number(checkbox.value));
  else selectedSongs.delete(Number(checkbox.value));
  updateManagerSelection();
});
importBundles.addEventListener("change", importSelectedBundles);
exportBundle.addEventListener("click", exportSelectedSongs);
deleteSongs.addEventListener("click", () => {
  const songs = savedSongs.filter(({ id }) => selectedSongs.has(id));
  if (!songs.length) return;
  byId("delete-title").textContent = songs.length === 1 ?
    `Delete “${songs[0].title}”?` : `Delete ${number.format(songs.length)} songs?`;
  byId("accept-delete").textContent = songs.length === 1 ? "Delete song" : "Delete songs";
  confirmDelete.returnValue = "";
  confirmDelete.showModal();
});
confirmDelete.addEventListener("close", () => {
  if (confirmDelete.returnValue === "delete") deleteSelectedSongs();
});
song.addEventListener("change", chooseAudio);
lrc.addEventListener("change", importLyrics);
editorAudio.addEventListener("durationchange", updateSetup);
editorAudio.addEventListener("error", () => {
  if (editorAudioUrl) sourceStatus("The song preview couldn’t be played.", true);
  updateSetup();
});
editorLyrics.addEventListener("input", () => {
  editorDirty = true;
  sourceStatus("");
  updateSetup();
});
cover.addEventListener("change", () => {
  const file = cover.files[0];
  if (!file) return;
  cover.value = "";
  runSetup("Opening cover image…", async () => {
    try {
      const image = await createImageBitmap(file);
      image.close();
    } catch {
      throw new Error("This image couldn’t be opened. Choose a PNG, JPEG, WebP or GIF.");
    }
    setCover(file);
    editorDirty = true;
    sourceStatus("Cover image added.");
  });
});
removeCover.addEventListener("click", () => {
  setCover(undefined);
  editorDirty = true;
  sourceStatus("Cover image removed.");
  updateSetup();
  cover.focus();
});
for (const field of [songName, artistName]) {
  field.addEventListener("input", () => {
    delete field.dataset.autofill;
    editorDirty = true;
    updateSetup();
  });
}
typing.addEventListener("input", (event) => {
  if (!event.isComposing) typed();
  else {
    revision++;
    showTranscript(typing.value.length);
  }
});
function selectDifficulty() {
  byId("difficulty-detail").textContent = difficulties[selectedDifficulty()].detail;
  renderLibrary();
}
difficultyField.addEventListener("change", selectDifficulty);
typing.addEventListener("selectionchange", () => showTranscript());
typing.addEventListener("compositionend", typed);
typing.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) submitRecallLine();
});
document.addEventListener("click", (event) => {
  if (!session || complete || event.target.closest("button, input, label")) return;
  if (getSelection()?.isCollapsed) typing.focus({ preventScroll: true });
});
document.addEventListener("keydown", (event) => {
  if (!session || complete || event.isComposing || event.defaultPrevented) return;
  if (event.key === "Escape") {
    event.preventDefault();
    if (!session.race) restartClip();
    return;
  }
  if (recallMode() && typing.disabled) return;
  if (event.target === typing || event.metaKey || (event.ctrlKey || event.altKey) && !event.getModifierState("AltGraph")) return;
  if (event.key === " " && event.target.closest?.("button, input, .file-control")) return;
  const backspace = event.key === "Backspace";
  if (!backspace && (event.key.length > 16 || characters(event.key).length !== 1)) return;

  event.preventDefault();
  typing.focus({ preventScroll: true });
  if (backspace) {
    const graphemes = Array.from(segmenter.segment(typing.value));
    if (graphemes.length) typing.value = typing.value.slice(0, graphemes.at(-1).index);
  } else {
    typing.value += event.key;
  }
  typing.setSelectionRange(typing.value.length, typing.value.length);
  typed();
});
new ResizeObserver(draw).observe(wave);
refreshLibrary();
