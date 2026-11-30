"use strict";

const historyPage = byId("history");
const historySong = byId("history-song");
const historyList = byId("history-runs");
const historyClear = byId("clear-history");
const historyConfirm = byId("confirm-clear-history");
let historyQuery = 0;
let historyPlayback;
let historyAudio;
let deletingHistory = false;

function historyStatus(message, error = false) {
  const status = byId("history-status");
  status.textContent = message;
  status.classList.toggle("error", error);
}

function openHistory() {
  showPage("history");
  loadHistory();
}

async function loadHistory() {
  const query = ++historyQuery;
  const selected = historySong.value;
  historySong.replaceChildren(new Option("All songs", ""), ...savedSongs.map(({ id, title, artist }) =>
    new Option(artist ? `${title} · ${artist}` : title, id)));
  historySong.value = Array.from(historySong.options).some(({ value }) => value === selected) ? selected : "";
  const songId = historySong.value ? Number(historySong.value) : null;
  stopHistoryPlayback();
  historyClear.disabled = true;
  historyList.replaceChildren();
  historyStatus("Loading history…");
  try {
    const runs = await libraryRequest("readonly", (store) =>
      songId === null ? store.getAll() : store.index("songId").getAll(songId), "history");
    if (historyPage.hidden || query !== historyQuery) return;
    runs.sort((a, b) => b.date - a.date || b.id - a.id);
    const rows = document.createDocumentFragment();
    for (const run of runs) rows.append(historyRun(run));
    historyList.replaceChildren(rows);
    historyClear.disabled = deletingHistory || !runs.length;
    historyClear.textContent = songId === null ? "Clear all history" : "Clear song history";
    historyStatus(runs.length ? "" : "No runs in this history yet. Finish a song to save your run.");
  } catch (error) {
    if (!historyPage.hidden && query === historyQuery) {
      historyStatus(error?.message || "History couldn’t be loaded.", true);
    }
  }
}

function historyRun(run) {
  const count = run.mistakes.length;
  const details = document.createElement(count ? "details" : "div");
  details.className = "history-run";
  const summary = document.createElement(count ? "summary" : "div");
  summary.className = "history-run-heading";
  const info = document.createElement("span");
  const title = document.createElement("strong");
  title.dir = "auto";
  title.textContent = run.title;
  const description = document.createElement("span");
  description.textContent = `${modeName(run.mode)} · ${difficulties[run.difficulty].label} · ${finishDate.format(run.date)}`;
  info.append(title, description);
  const metrics = document.createElement("span");
  const score = run.mode === "standard" ? `${number.format(run.score)} pts` : percentage.format(run.score);
  const result = document.createElement("strong");
  result.textContent = `${score} · ${finishTime(run.time)}`;
  const misses = document.createElement("span");
  misses.textContent = count ? `${number.format(count)} ${count === 1 ? "missed clip" : "missed clips"}` : "No missed clips";
  metrics.append(result, misses);
  summary.append(info, metrics);
  details.append(summary);
  if (!count) return details;
  details.addEventListener("toggle", () => {
    if (details.open && details.childElementCount === 1) {
      const clips = document.createElement("ol");
      clips.className = "history-clips";
      for (const mistake of run.mistakes) {
        const clip = document.createElement("li");
        const heading = document.createElement("div");
        heading.className = "history-clip-heading";
        const label = document.createElement("strong");
        label.textContent = `Clip ${mistake.index + 1} · ${clock(mistake.start)}`;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = "Play clip";
        button.setAttribute("aria-label", `Play clip ${mistake.index + 1}`);
        button.addEventListener("click", () => playHistoryClip(run.songId, mistake, button));
        heading.append(label, button);
        const comparison = document.createElement("div");
        comparison.className = "recall-comparison history-comparison";
        comparison.append(
          memoryAnswerRow("Expected", mistake.expected).row,
          ...mistake.answers.map((answer, index) => memoryAnswerRow(
            mistake.answers.length === 1 ? "You typed" : `Attempt ${index + 1}`,
            answer || "No answer"
          ).row)
        );
        clip.append(heading, comparison);
        clips.append(clip);
      }
      details.append(clips);
    } else if (!details.open && details.contains(historyPlayback?.button ?? null)) {
      stopHistoryPlayback();
    }
  });
  return details;
}

function stopHistoryPlayback() {
  const playing = historyPlayback;
  if (!playing) return;
  historyPlayback = undefined;
  if (playing.node) {
    playing.node.onended = null;
    playing.node.stop();
    playing.node.disconnect();
  }
  playing.button.textContent = "Play clip";
  playing.button.setAttribute("aria-label", `Play clip ${playing.index + 1}`);
}

function leaveHistory() {
  stopHistoryPlayback();
  historyAudio = undefined;
}

async function playHistoryClip(songId, { index, start, end }, button) {
  const wasPlaying = historyPlayback?.button === button;
  stopHistoryPlayback();
  if (wasPlaying) return;
  const song = savedSongs.find(({ id }) => id === songId);
  if (!song) {
    historyStatus("This song is no longer in the library.", true);
    return;
  }
  const playing = { button, index };
  historyPlayback = playing;
  button.textContent = "Cancel";
  button.setAttribute("aria-label", `Cancel clip ${index + 1}`);
  historyStatus("");
  try {
    if (historyAudio?.file !== song.audio) {
      const cached = { file: song.audio, buffer: song.audio.arrayBuffer().then((bytes) => context.decodeAudioData(bytes)) };
      historyAudio = cached;
      cached.buffer.catch(() => { if (historyAudio === cached) historyAudio = undefined; });
    }
    const [, audio] = await Promise.all([context.resume(), historyAudio.buffer]);
    if (historyPlayback !== playing || historyPage.hidden) return;
    const duration = Math.min(end, audio.duration) - start;
    if (duration <= 0) throw new Error("This clip is outside the saved audio.");
    const node = context.createBufferSource();
    node.buffer = audio;
    node.connect(context.destination);
    node.onended = () => {
      if (historyPlayback !== playing) return;
      node.disconnect();
      playing.node = undefined;
      stopHistoryPlayback();
    };
    node.start(0, start, duration);
    playing.node = node;
    button.textContent = "Stop clip";
    button.setAttribute("aria-label", `Stop clip ${index + 1}`);
  } catch (error) {
    if (historyPlayback === playing) {
      stopHistoryPlayback();
      historyStatus(error?.message || "This clip couldn’t be played.", true);
    }
  }
}

function deleteHistoryEntries(store, songId) {
  if (songId === null) return store.clear();
  const request = store.index("songId").openCursor(songId);
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    cursor.delete();
    cursor.continue();
  };
  return request;
}

historySong.addEventListener("change", loadHistory);
historyClear.addEventListener("click", () => {
  const selected = historySong.selectedOptions[0];
  historyConfirm.dataset.song = selected.value;
  byId("clear-history-title").textContent = selected.value
    ? `Clear history for “${savedSongs.find(({ id }) => id === Number(selected.value)).title}”?`
    : "Clear all song history?";
  historyConfirm.returnValue = "";
  historyConfirm.showModal();
});
historyConfirm.addEventListener("close", async () => {
  if (historyConfirm.returnValue !== "clear" || deletingHistory) return;
  const songId = historyConfirm.dataset.song ? Number(historyConfirm.dataset.song) : null;
  deletingHistory = historyClear.disabled = true;
  stopHistoryPlayback();
  try {
    await libraryRequest("readwrite", (store) => deleteHistoryEntries(store, songId), "history");
    deletingHistory = false;
    if (!historyPage.hidden) await loadHistory();
  } catch (error) {
    deletingHistory = historyClear.disabled = false;
    historyStatus(error?.message || "History couldn’t be cleared.", true);
  }
});
