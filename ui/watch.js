"use strict";

const watchOrigin = "http://molo-player.localhost";
const watchForm = byId("watch-form");
const watchUrl = byId("watch-url");
const watchFile = byId("watch-file");
const watchLyrics = byId("watch-lyrics");
let watchFrame;
let watchVideoId;
let watchTimer;
let watchTime;
let watchCues = [];
let watchIndex = -1;
let watchFileRevision = 0;

function youtubeVideoId(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return null;
  let id;
  if (url.hostname === "youtu.be") {
    id = url.pathname.match(/^\/([\w-]+)\/?$/)?.[1];
  } else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(url.hostname)) {
    id = url.pathname === "/watch"
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)\/?$/)?.[1];
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id ?? "") ? id : null;
}

function watchStatus(id, message, error = false) {
  const status = byId(id);
  status.textContent = message;
  status.classList.toggle("error", error);
}

function clearWatchLyrics() {
  watchFileRevision++;
  watchFile.value = "";
  watchCues = [];
  watchIndex = -1;
  watchLyrics.hidden = byId("watch-remove").hidden = true;
  watchLyrics.replaceChildren();
  watchStatus("watch-lyric-status", "Optional. Choose an LRC timed to this video.");
}

function stopWatching() {
  clearTimeout(watchTimer);
  watchFrame?.remove();
  watchFrame = watchTime = watchVideoId = undefined;
  byId("watch-layout").hidden = true;
  byId("watch-browser").hidden = true;
  watchForm.reset();
  watchUrl.removeAttribute("aria-invalid");
  watchStatus("watch-status", "");
  clearWatchLyrics();
}

function updateWatchCue() {
  watchIndex = updateTimedLyric(watchLyrics, watchCues, watchIndex, watchTime);
}

byId("open-watch").addEventListener("click", () => {
  showPage("watch");
  watchUrl.focus();
});

watchUrl.addEventListener("input", () => watchUrl.removeAttribute("aria-invalid"));
watchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const id = youtubeVideoId(watchUrl.value.trim());
  if (!id) {
    watchUrl.setAttribute("aria-invalid", "true");
    watchStatus("watch-status", "Paste a link to a YouTube video.", true);
    watchUrl.focus();
    return;
  }
  watchUrl.removeAttribute("aria-invalid");
  if (id !== watchVideoId) clearWatchLyrics();
  watchVideoId = id;
  const browserLink = byId("watch-browser");
  browserLink.href = `https://www.youtube.com/watch?v=${id}`;
  browserLink.hidden = false;
  clearTimeout(watchTimer);
  watchFrame?.remove();
  watchTime = undefined;
  updateWatchCue();
  watchFrame = document.createElement("iframe");
  watchFrame.title = "YouTube video player";
  watchFrame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox");
  watchFrame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  watchFrame.src = `${watchOrigin}/?v=${id}`;
  byId("watch-video").append(watchFrame);
  byId("watch-layout").hidden = false;
  watchStatus("watch-status", "Loading YouTube player…");
  watchTimer = setTimeout(() => {
    watchStatus("watch-status", "YouTube took too long to respond. Check your connection and try again.", true);
  }, 15000);
});

window.addEventListener("message", (event) => {
  if (event.origin !== watchOrigin || event.source !== watchFrame?.contentWindow) return;
  if (event.data?.type === "ready") {
    clearTimeout(watchTimer);
    if (!watchUrl.hasAttribute("aria-invalid")) watchStatus("watch-status", "");
  } else if (event.data?.type === "error") {
    clearTimeout(watchTimer);
    watchTime = undefined;
    updateWatchCue();
    const messages = {
      100: "This video is private or unavailable. Open it in your browser to check access.",
      101: "YouTube blocked embedded playback. Open the video in your browser.",
      150: "YouTube blocked embedded playback. Open the video in your browser.",
      153: "YouTube refused to load the embedded player. Open the video in your browser."
    };
    watchStatus("watch-status", messages[event.data.code] ?? "YouTube couldn’t play this video here. If YouTube asks you to sign in, open the video in your browser.", true);
  } else if (event.data?.type === "time" && Number.isFinite(event.data.seconds)) {
    watchTime = event.data.seconds;
    updateWatchCue();
  }
});

byId("watch-remove").addEventListener("click", () => {
  clearWatchLyrics();
  watchFile.focus();
});
watchFile.addEventListener("change", async () => {
  const file = watchFile.files[0];
  if (!file) return;
  clearWatchLyrics();
  const revision = watchFileRevision;
  byId("watch-remove").hidden = false;
  watchStatus("watch-lyric-status", "Reading lyrics…");
  try {
    const cues = await host("parse", { text: await file.text() });
    if (revision !== watchFileRevision) return;
    if (!cues.length) throw new Error("This file has no timed lyrics. Choose an LRC with timestamps.");
    watchCues = cues;
    renderTimedLyrics(watchLyrics, cues, (seconds) => {
      watchFrame?.contentWindow.postMessage({ type: "seek", seconds }, watchOrigin);
    });
    watchLyrics.hidden = false;
    watchStatus("watch-lyric-status", file.name);
    updateWatchCue();
  } catch (error) {
    if (revision === watchFileRevision) watchStatus("watch-lyric-status", error.message, true);
  }
});
