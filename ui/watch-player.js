"use strict";

const appOrigin = "http://molo.localhost";
const send = (type, fields) => parent.postMessage({ type, ...fields }, appOrigin);
const videoId = new URLSearchParams(location.search).get("v");
let player;
let timer;

if (/^[A-Za-z0-9_-]{11}$/.test(videoId ?? "")) {
  const embed = document.createElement("iframe");
  embed.title = "YouTube video";
  embed.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  const params = new URLSearchParams({ enablejsapi: "1", origin: location.origin, playsinline: "1" });
  embed.src = `https://www.youtube.com/embed/${videoId}?${params}`;
  document.body.append(embed);

  window.onYouTubeIframeAPIReady = () => {
    new YT.Player(embed, {
      events: {
        onReady(event) {
          player = event.target;
          send("ready");
          timer = setInterval(() => {
            send("time", { seconds: player.getCurrentTime() });
          }, 150);
        },
        onError(event) {
          clearInterval(timer);
          send("error", { code: event.data });
        }
      }
    });
  };
  const api = document.createElement("script");
  api.src = "https://www.youtube.com/iframe_api";
  api.addEventListener("error", () => send("error"));
  document.head.append(api);
}

window.addEventListener("message", (event) => {
  if (event.source !== parent || event.origin !== appOrigin || event.data?.type !== "seek") return;
  if (Number.isFinite(event.data.seconds) && event.data.seconds >= 0) player?.seekTo(event.data.seconds, true);
});
