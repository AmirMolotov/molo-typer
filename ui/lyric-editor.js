"use strict";

{
  const audio = editorAudio;
  const seek = byId("editor-seek");
  const fitWave = byId("editor-fit-wave");
  const wave = byId("editor-waveform");
  const ruler = byId("editor-ruler");
  const waveStatus = byId("editor-wave-status");
  const playButton = byId("editor-play");
  const speed = byId("editor-speed");
  const queue = byId("editor-lines");
  const lineMenu = byId("editor-line-menu");
  const removeTime = byId("editor-remove-time");
  const deleteLine = byId("editor-delete-line");
  const jump = byId("editor-jump");
  const earlier = byId("editor-earlier");
  const later = byId("editor-later");
  const syncStatus = byId("editor-sync-status");
  const query = byId("youtube-query");
  const language = byId("youtube-language");
  const search = byId("youtube-search");
  const useCaptions = byId("youtube-use-captions");
  const searchResults = byId("youtube-results");
  const sessionDetails = byId("youtube-session");
  const cookies = byId("youtube-cookies");
  const browserSession = byId("youtube-browser");
  const removeSession = byId("youtube-remove-session");
  const retry = byId("youtube-retry");
  const timestamp = /^\[(\d+):(\d+)(?:\.(\d*))?\]/;
  const timestampPrefix = /^(?:\[\d+:\d+(?:\.\d*)?\])+/;
  let rows = [];
  let buttons = [];
  let active;
  let cues = [];
  let playingRow = -1;
  let menuRow = -1;
  let undoEdit;
  let selectedText;
  let lyricOffset = 0;
  let peaks = [];
  let waveformRevision = 0;
  let frame = 0;
  let downloadedLyrics;
  let downloadedCaptionLanguage;
  let selectFirstAfterPaste = false;
  let searching = false;
  let videoToRetry;
  let zoom = 1;
  let viewStart = 0;
  let rulerStart;
  let rulerEnd;

  function timeLabel(milliseconds) {
    return `${clock(milliseconds / 1000)}.${String(milliseconds % 1000).padStart(3, "0")}`;
  }

  function youtubeStatus(message, error = false) {
    const status = byId("youtube-status");
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function activeLine() {
    const position = editorLyrics.selectionStart;
    return rows.findIndex((row) => position >= row.start && position <= row.end);
  }

  function renderSelection(reveal = false) {
    const selected = activeLine();
    if (active !== selected) {
      buttons[active]?.removeAttribute("aria-current");
      buttons[selected]?.setAttribute("aria-current", "true");
      active = selected;
      for (const [index, button] of buttons.entries()) button.tabIndex = index === Math.max(0, active) ? 0 : -1;
    }
    if (reveal && buttons[selected]) {
      const button = buttons[selected];
      const top = button.offsetTop;
      const bottom = top + button.offsetHeight;
      if (top < queue.scrollTop) queue.scrollTop = top;
      else if (bottom > queue.scrollTop + queue.clientHeight) queue.scrollTop = bottom - queue.clientHeight;
    }
    const timed = rows[selected]?.milliseconds !== undefined;
    const loaded = Number.isFinite(audio.duration);
    stampLine.disabled = busy || !loaded || selected < 0;
    jump.disabled = earlier.disabled = later.disabled = busy || !loaded || !timed;
  }

  function selectRow(index) {
    const row = rows[index];
    if (!row) return;
    editorLyrics.setSelectionRange(row.start, row.start);
    renderSelection(true);
  }

  function renderPlayingLine(force = false) {
    const cue = Number.isFinite(audio.duration) ?
      cues.findLast(([time]) => time <= Math.round(audio.currentTime * 1000)) : undefined;
    const current = cue?.[1] ?? -1;
    if (playingRow === current && !force) return;
    buttons[playingRow]?.removeAttribute("data-playing");
    const button = buttons[current];
    if (button) button.dataset.playing = "";
    playingRow = current;
    if (!button || !queue.clientHeight || lineMenu.matches(":popover-open")) return;
    queue.style.setProperty("--follow-inset", `${queue.clientHeight / 2}px`);
    queue.scrollTop = button.offsetTop + (button.offsetHeight - queue.clientHeight) / 2;
  }

  function showLineMenu(index, x, y) {
    if (busy) return;
    menuRow = index;
    removeTime.disabled = !timestampPrefix.test(rows[index].text);
    if (!lineMenu.matches(":popover-open")) lineMenu.showPopover();
    lineMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - lineMenu.offsetWidth - 8))}px`;
    lineMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - lineMenu.offsetHeight - 8))}px`;
    (removeTime.disabled ? deleteLine : removeTime).focus({ preventScroll: true });
  }

  function editLine(remove) {
    const row = rows[menuRow];
    if (!row || busy) return;
    const index = menuRow;
    const source = editorLyrics.value;
    const start = remove && row.end === source.length && row.start > 0 ? row.start - 1 : row.start;
    const end = remove && row.end < source.length ? row.end + 1 : row.end;
    const indent = source.slice(row.start, row.end).match(/^\s*/)[0];
    const replacement = remove ? "" : indent + row.text.replace(timestampPrefix, "").trimStart();
    lineMenu.hidePopover();
    editorLyrics.setRangeText(replacement, start, end, "start");
    undoEdit = { before: source, after: editorLyrics.value, selection: row.start };
    editorDirty = true;
    syncStatus.textContent = "";
    sourceStatus(`${remove ? "Line deleted." : "Time removed."} Ctrl+Z to undo.`);
    updateSetup();
    const next = Math.min(index, rows.length - 1);
    selectRow(next);
    (buttons[next] ?? queue).focus({ preventScroll: true });
  }

  removeTime.addEventListener("click", () => editLine(false));
  deleteLine.addEventListener("click", () => editLine(true));
  lineMenu.addEventListener("toggle", ({ newState }) => {
    if (newState === "closed" && !audio.paused) renderPlayingLine(true);
  });

  function updateRows() {
    const source = editorLyrics.value;
    if (selectedText !== source) {
      if (lineMenu.matches(":popover-open")) lineMenu.hidePopover();
      selectedText = source;
      const offsets = [...source.matchAll(/^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/gm)];
      const offset = Number(offsets.at(-1)?.[1] ?? 0);
      lyricOffset = Number.isSafeInteger(offset) ? offset : 0;
      let start = 0;
      rows = [];
      const timeline = new Map();
      for (const line of source.split("\n")) {
        const text = line.trimStart();
        const prefix = text.match(timestampPrefix)?.[0] ?? "";
        const lyric = text.slice(prefix.length).trim();
        const timestamps = [...prefix.matchAll(/\[(\d+):(\d+)(?:\.(\d*))?\]/g)].flatMap(([, minutes, seconds, fraction]) => {
          const milliseconds = Number(minutes) * 60000 + Number(seconds) * 1000 +
            Number((fraction ?? "").slice(0, 3).padEnd(3, "0"));
          return Number(seconds) < 60 && Number.isSafeInteger(milliseconds) ? [milliseconds] : [];
        });
        const index = lyric && !/^\[[a-z]+:/i.test(text) ? rows.length : -1;
        if (index >= 0) {
          rows.push({
            start, end: start + line.length, text, lyric,
            milliseconds: timestamps[0]
          });
        }
        for (const rawTime of timestamps) {
          const time = Math.max(0, rawTime + lyricOffset);
          if (!timeline.has(time) || timeline.get(time) === -1) timeline.set(time, index);
        }
        start += line.length + 1;
      }
      cues = [...timeline].sort(([first], [second]) => first - second);
      if (!cues.length) queue.style.removeProperty("--follow-inset");
      const timed = rows.filter((row) => row.milliseconds !== undefined).length;
      byId("editor-line-count").textContent = rows.length ? `${timed} of ${rows.length} timed` : "";
      if (!rows.length) {
        const empty = document.createElement("li");
        empty.className = "editor-queue-empty";
        empty.textContent = "Paste lyrics to start syncing.";
        queue.replaceChildren(empty);
        buttons = [];
      } else {
        buttons = rows.map((row, index) => {
          const item = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.tabIndex = index === 0 ? 0 : -1;
          const timing = document.createElement("span");
          timing.textContent = row.milliseconds === undefined ? "Untimed" : timeLabel(Math.max(0, row.milliseconds + lyricOffset));
          const lyric = document.createElement("span");
          lyric.dir = "auto";
          lyric.textContent = row.lyric;
          button.append(timing, lyric);
          button.addEventListener("click", () => {
            selectRow(index);
            if (row.milliseconds !== undefined) seekTo((row.milliseconds + lyricOffset) / 1000);
          });
          button.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            const bounds = button.getBoundingClientRect();
            showLineMenu(index, event.clientX || bounds.left, event.clientY || bounds.bottom);
          });
          button.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            const next = index + (event.key === "ArrowDown" ? 1 : -1);
            selectRow(next);
            buttons[next]?.focus({ preventScroll: true });
          });
          item.append(button);
          return button;
        });
        queue.replaceChildren(...buttons.map((button) => button.parentElement));
      }
      active = undefined;
      playingRow = -1;
      renderPlayingLine(true);
    }
    renderSelection(true);
  }

  function setTime(milliseconds, advance) {
    const index = activeLine();
    const row = rows[index];
    if (!row || !Number.isSafeInteger(milliseconds) || milliseconds < 0) {
      syncStatus.classList.add("error");
      syncStatus.textContent = "This playback time comes before the LRC offset. Choose a later time.";
      return;
    }
    const tag = `[${timeLabel(milliseconds).padStart(9, "0")}]`;
    const text = tag + row.text.replace(timestamp, "");
    const next = rows[index + 1];
    editorLyrics.setRangeText(text, row.start, row.end, "start");
    if (advance && next) {
      const position = next.start + text.length - (row.end - row.start);
      editorLyrics.setSelectionRange(position, position);
    }
    editorDirty = true;
    syncStatus.classList.remove("error");
    syncStatus.textContent = "";
    sourceStatus("");
    updateSetup();
  }

  function setAtPlayhead() {
    if (!stampLine.disabled) setTime(Math.round(audio.currentTime * 1000) - lyricOffset, true);
  }

  function seekTo(seconds) {
    if (!Number.isFinite(audio.duration)) return;
    const position = Math.min(audio.duration, Math.max(0, seconds));
    if (position < viewStart || position > viewStart + audio.duration / zoom) {
      setWaveWindow(position - audio.duration / zoom / 2, zoom);
    }
    audio.currentTime = position;
    renderTransport();
  }

  function setWaveWindow(start, nextZoom) {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    zoom = nextZoom;
    viewStart = Math.max(0, Math.min(audio.duration - audio.duration / zoom, start));
  }

  function zoomWave(factor, anchor) {
    const duration = audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const limit = Math.max(1, Math.min(24, duration));
    const nextZoom = Math.max(1, Math.min(limit, zoom * factor));
    setWaveWindow(viewStart + anchor * (duration / zoom - duration / nextZoom), nextZoom);
    renderTransport();
  }

  function renderRuler(start, end) {
    if (rulerStart === start && rulerEnd === end) return;
    rulerStart = start;
    rulerEnd = end;
    for (const [index, tick] of [...ruler.children].entries()) {
      const seconds = start + (end - start) * index / 4;
      tick.textContent = Number.isFinite(seconds) ?
        (zoom > 1 ? timeLabel(Math.round(seconds * 1000)).slice(0, -2) : clock(seconds)) : "—";
    }
  }

  function drawTimeline() {
    const width = wave.clientWidth;
    const height = wave.clientHeight;
    if (!width || !height) return;
    const scale = window.devicePixelRatio || 1;
    if (wave.width !== Math.round(width * scale) || wave.height !== Math.round(height * scale)) {
      wave.width = Math.round(width * scale);
      wave.height = Math.round(height * scale);
    }
    const ctx = wave.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const duration = audio.duration;
    for (let index = 0; index < 5; index++) {
      ctx.fillStyle = "#3d334a";
      ctx.fillRect(Math.min(width - 1, index * width / 4), 0, 1, height);
    }
    if (!Number.isFinite(duration)) return;
    const span = duration / zoom;
    const playhead = (audio.currentTime - viewStart) / span * width || 0;
    for (let x = 0; x < width; x += 3) {
      const start = Math.floor((viewStart + x / width * span) / duration * peaks.length);
      const end = Math.min(peaks.length, Math.ceil((viewStart + (x + 3) / width * span) / duration * peaks.length));
      let peak = 0;
      for (let index = start; index < end; index++) peak = Math.max(peak, peaks[index]);
      const magnitude = Math.max(1, peak * (height - 10));
      ctx.fillStyle = x < playhead ? "#d1b2ff" : "#79668f";
      ctx.fillRect(x, (height - magnitude) / 2, 2, magnitude);
    }
    if (playhead < 0 || playhead > width) return;
    const cursor = Math.min(width - 1, playhead);
    ctx.fillStyle = "#f3eefb";
    ctx.fillRect(cursor, 0, 1, height);
    ctx.beginPath();
    ctx.moveTo(cursor - 5, 0);
    ctx.lineTo(cursor + 6, 0);
    ctx.lineTo(cursor, 6);
    ctx.fill();
  }

  function renderTransport() {
    const duration = audio.duration;
    const loaded = Number.isFinite(duration);
    const position = Math.round(audio.currentTime * 1000);
    seek.min = loaded ? viewStart : 0;
    seek.max = loaded ? Math.min(duration, viewStart + duration / zoom) : 1;
    seek.value = String(audio.currentTime);
    seek.setAttribute("aria-valuetext", `${clock(audio.currentTime)} of ${loaded ? clock(duration) : "unknown duration"}, ${zoom.toFixed(1)} times zoom`);
    renderRuler(loaded ? viewStart : undefined, loaded ? Number(seek.max) : undefined);
    byId("editor-position").textContent = `${timeLabel(position)} / ${loaded ? clock(duration) : "—"}`;
    playButton.setAttribute("aria-label", audio.paused ? "Play song" : "Pause song");
    playButton.classList.toggle("playing", !audio.paused);
    playButton.disabled = seek.disabled = speed.disabled = !loaded;
    fitWave.hidden = !loaded || zoom === 1;
    byId("editor-rewind").disabled = byId("editor-forward").disabled = !loaded;
    drawTimeline();
    renderPlayingLine();
  }

  function animatePlayhead() {
    if (audio.currentTime > viewStart + audio.duration / zoom || audio.currentTime < viewStart) {
      setWaveWindow(audio.currentTime - audio.duration / zoom / 6, zoom);
    }
    renderTransport();
    if (!audio.paused && !audio.ended) frame = requestAnimationFrame(animatePlayhead);
  }

  audio.addEventListener("editoraudiochange", async ({ detail: file }) => {
    const revision = ++waveformRevision;
    peaks = [];
    zoom = 1;
    viewStart = 0;
    downloadedLyrics = undefined;
    downloadedCaptionLanguage = undefined;
    videoToRetry = undefined;
    useCaptions.hidden = true;
    syncStatus.textContent = "";
    undoEdit = undefined;
    queue.style.removeProperty("--follow-inset");
    youtubeStatus("");
    waveStatus.textContent = file ? "Reading waveform…" : "Load a song to see its waveform.";
    waveStatus.hidden = false;
    renderTransport();
    if (!file) return;
    try {
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      if (revision !== waveformRevision) return;
      const bins = 10000;
      peaks = Array(bins).fill(0);
      const stride = Math.max(1, Math.floor(buffer.length / 180000));
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const samples = buffer.getChannelData(channel);
        for (let sample = 0; sample < samples.length; sample += stride) {
          const bin = Math.floor(sample * bins / samples.length);
          peaks[bin] = Math.max(peaks[bin], Math.abs(samples[sample]));
        }
      }
      waveStatus.hidden = true;
    } catch {
      if (revision !== waveformRevision) return;
      waveStatus.textContent = "Waveform unavailable";
    }
    drawTimeline();
  });

  ruler.replaceChildren(...Array.from({ length: 5 }, () => {
    const tick = document.createElement("span");
    tick.textContent = "—";
    return tick;
  }));
  audio.addEventListener("durationchange", renderTransport);
  audio.addEventListener("play", () => {
    cancelAnimationFrame(frame);
    animatePlayhead();
  });
  for (const event of ["pause", "ended", "seeked", "emptied"]) audio.addEventListener(event, renderTransport);
  function togglePlayback() {
    if (playButton.disabled) return;
    if (audio.paused) audio.play().catch(() => sourceStatus("The preview couldn’t start.", true));
    else audio.pause();
  }
  playButton.addEventListener("click", togglePlayback);
  byId("editor-show-lyrics").addEventListener("click", () => setEditorPane("lyrics"));
  byId("editor-show-sync").addEventListener("click", () => setEditorPane("sync"));
  function setEditorPane(pane) {
    byId("editor-workspace").dataset.pane = pane;
    byId("editor-show-lyrics").setAttribute("aria-pressed", String(pane === "lyrics"));
    byId("editor-show-sync").setAttribute("aria-pressed", String(pane === "sync"));
    if (pane === "sync") renderPlayingLine(true);
  }
  seek.addEventListener("wheel", (event) => {
    if (seek.disabled) return;
    const delta = event.deltaY || event.deltaX;
    if (!delta) return;
    event.preventDefault();
    if (event.shiftKey) {
      setWaveWindow(viewStart + Math.sign(delta) * audio.duration / zoom / 4, zoom);
      renderTransport();
    } else {
      const bounds = seek.getBoundingClientRect();
      const anchor = (event.clientX - bounds.left) / bounds.width;
      zoomWave(delta < 0 ? 1.35 : 1 / 1.35, anchor);
    }
  }, { passive: false });
  seek.addEventListener("keydown", (event) => {
    if (event.key !== "+" && event.key !== "-" && event.key !== "=") return;
    event.preventDefault();
    zoomWave(event.key === "-" ? 1 / 1.35 : 1.35, .5);
  });
  fitWave.addEventListener("click", () => {
    setWaveWindow(0, 1);
    renderTransport();
    seek.focus({ preventScroll: true });
  });
  speed.addEventListener("change", () => { audio.playbackRate = Number(speed.value); });
  seek.addEventListener("input", () => { seekTo(seek.valueAsNumber); renderTransport(); });
  byId("editor-rewind").addEventListener("click", () => seekTo(audio.currentTime - 5));
  byId("editor-forward").addEventListener("click", () => seekTo(audio.currentTime + 5));
  jump.addEventListener("click", () => seekTo((rows[activeLine()].milliseconds + lyricOffset) / 1000));
  earlier.addEventListener("click", () => setTime(Math.max(0, rows[activeLine()].milliseconds - 100), false));
  later.addEventListener("click", () => setTime(rows[activeLine()].milliseconds + 100, false));
  stampLine.addEventListener("click", setAtPlayhead);
  editorLyrics.addEventListener("paste", () => {
    selectFirstAfterPaste = !editorLyrics.value.trim() ||
      (editorLyrics.selectionStart === 0 && editorLyrics.selectionEnd === editorLyrics.value.length);
  });
  editorLyrics.addEventListener("input", () => {
    syncStatus.textContent = "";
    undoEdit = undefined;
    if (selectFirstAfterPaste) selectRow(0);
    selectFirstAfterPaste = false;
  });
  editorLyrics.addEventListener("selectionchange", () => renderSelection(true));
  byId("setup").addEventListener("keydown", (event) => {
    if (byId("editor-workspace").hidden || event.isComposing || event.target.closest("dialog, #editor-line-menu")) return;
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z" &&
        undoEdit?.after === editorLyrics.value) {
      event.preventDefault();
      editorLyrics.value = undoEdit.before;
      editorLyrics.setSelectionRange(undoEdit.selection, undoEdit.selection);
      undoEdit = undefined;
      syncStatus.textContent = "";
      sourceStatus("Line edit undone.");
      updateSetup();
      return;
    }
    if (event.key === " " && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) togglePlayback();
    } else if (event.ctrlKey && event.key === "Enter") {
      event.preventDefault();
      setAtPlayhead();
    }
  });
  new ResizeObserver(drawTimeline).observe(wave);
  new ResizeObserver(() => renderPlayingLine(true)).observe(queue);

  function loadCaptions() {
    editorLyrics.value = loadedLyrics = downloadedLyrics;
    editorLanguages.value = normalizeLyricLanguages([downloadedCaptionLanguage]).join(", ");
    downloadedLyrics = undefined;
    useCaptions.hidden = true;
    editorDirty = true;
    sourceStatus("Captions loaded. Review their timing and text before saving.");
    updateSetup();
    selectRow(0);
  }

  async function importVideo(video) {
    if (busy) return;
    const browser = browserSession.value || undefined;
    const sessionFile = browser ? undefined : cookies.files[0];
    let needsSession = false;
    videoToRetry = undefined;
    await runSetup("Downloading MP3 and checking for captions…", async () => {
      const captionLanguage = language.value.trim();
      if (sessionFile && sessionFile.size > 512 * 1024) throw new Error("Choose a cookies.txt file up to 512 KB.");
      const session = sessionFile ? await sessionFile.text() : undefined;
      let track;
      try {
        track = await host("youtube_download", { video_id: video.id, language: captionLanguage, session, browser }, 165000);
      } catch (error) {
        if (error.code === "youtube_sign_in") {
          needsSession = true;
          sessionDetails.open = true;
          throw new Error(sessionFile || browser ?
            "YouTube still requires sign-in. Retry with a signed-in browser or open a local MP3 and use Find lyrics." :
            "YouTube requires sign-in. Select a signed-in browser and retry, or open a local MP3 and use Find lyrics.");
        }
        throw error;
      }
      const response = await fetch(track.audioPath);
      if (!response.ok) throw new Error("Couldn’t load the downloaded audio. Try importing it again.");
      const name = `${video.title.slice(0, 196)}.mp3`;
      const file = new File([await response.blob()], name, { type: "audio/mpeg" });
      audioFile = file;
      editorDirty = true;
      setEditorAudio(file);
      songName.value = video.title.slice(0, 200);
      artistName.value = (video.channel ?? "").slice(0, 200);
      songName.dataset.autofill = artistName.dataset.autofill = "";
      downloadedLyrics = track.lyrics;
      downloadedCaptionLanguage = captionLanguage;
      showEditorStage("workspace");
      if (downloadedLyrics && !editorLyrics.value.trim()) {
        loadCaptions();
      } else {
        useCaptions.hidden = !downloadedLyrics;
        const message = downloadedLyrics ? "Captions are available for this video." : track.captionWarning ?
          "Captions couldn’t be downloaded." : captionLanguage ? "No captions found in that language." : "";
        sourceStatus(`Audio imported. ${message}`.trim());
      }
    }, (message, error) => {
      if (error) {
        videoToRetry = video;
      }
      youtubeStatus(message, error);
    });
    if (needsSession) browserSession.focus();
  }

  cookies.addEventListener("change", () => {
    if (cookies.files.length) browserSession.value = "";
    updateYoutubeControls();
  });
  browserSession.addEventListener("change", () => {
    if (browserSession.value) cookies.value = "";
    updateYoutubeControls();
  });
  sessionDetails.addEventListener("toggle", updateYoutubeControls);
  removeSession.addEventListener("click", () => {
    cookies.value = "";
    browserSession.value = "";
    updateYoutubeControls();
    cookies.focus();
  });
  retry.addEventListener("click", () => {
    if (videoToRetry) importVideo(videoToRetry);
  });

  useCaptions.addEventListener("click", () => {
    if (!editorLyrics.value.trim() || window.confirm("Replace the lyrics in the editor with the downloaded captions?")) loadCaptions();
  });
  function updateYoutubeControls() {
    search.disabled = query.disabled = busy || searching;
    language.disabled = useCaptions.disabled = busy;
    const hasSession = Boolean(browserSession.value || cookies.files.length);
    browserSession.disabled = cookies.disabled = removeSession.disabled = busy;
    removeSession.hidden = !hasSession;
    retry.hidden = !videoToRetry || !sessionDetails.open;
    retry.disabled = busy || searching || !hasSession;
    byId("youtube-session-status").textContent = cookies.files.length ? "Session file selected" : "";
    for (const button of searchResults.querySelectorAll("button")) button.disabled = busy || searching;
  }

  search.addEventListener("click", async () => {
    if (!query.value.trim()) {
      youtubeStatus("Enter a song or artist to search.", true);
      query.focus();
      return;
    }
    searching = true;
    videoToRetry = undefined;
    updateYoutubeControls();
    youtubeStatus("Searching YouTube…");
    try {
      searchResults.replaceChildren();
      const results = await host("youtube_search", { query: query.value.trim() }, 35000);
      for (const video of results) {
        const row = document.createElement("li");
        const details = document.createElement("div");
        const title = document.createElement("strong");
        const caption = document.createElement("span");
        details.dir = "auto";
        title.textContent = video.title;
        caption.textContent = [video.channel, video.duration && clock(video.duration)].filter(Boolean).join(" · ");
        details.append(title, caption);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = "Import";
        button.setAttribute("aria-label", `Import ${video.title}`);
        button.addEventListener("click", () => importVideo(video));
        row.append(details, button);
        searchResults.append(row);
      }
      youtubeStatus(results.length ? "" : "No results. Try another song or artist.");
    } catch (error) {
      youtubeStatus(error.message, true);
    } finally {
      searching = false;
      updateYoutubeControls();
    }
  });
  query.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      search.click();
    }
  });
  language.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  document.addEventListener("editorstatechange", () => {
    const languages = lyricLanguageLabel(editorLanguages.value.split(","));
    byId("editor-language-summary").textContent = languages ? `· ${languages}` : "";
    byId("editor-player-title").textContent = editingSong?.title || songName.value.trim() || "Audio timeline";
    updateYoutubeControls();
    updateRows();
  });
  updateRows();
  renderTransport();
}
