"use strict";

let race;
let racePage = "menu";
let raceRevision = 0;
let racePending = false;
let raceNeedsBundle = false;
let publicRoomsTimer;
let publicRoomsPending = false;
const localRaceHashes = new WeakMap();
const raceRankingLabel = (ranking) => ranking === "time" ? "Fastest time" : "Most points";
let settingsReturn = "menu";
let raceName = localStorage.getItem("molo-typer-username") ?? "";

function raceStatus(message, error = false, countdown = false) {
  const view = byId("race-status");
  if (view.textContent !== message) view.textContent = message;
  view.classList.toggle("error", error);
  view.classList.toggle("countdown", countdown);
}

function activeRacePanel() {
  return race ? byId("race-lobby") : byId("race-entry").querySelector(`[data-race-view="${racePage}"]`);
}

function focusRacePanel() {
  activeRacePanel().querySelector("h1, h2").focus({ preventScroll: true });
}

function syncRaceLayout() {
  byId("race-entry").hidden = byId("race-settings").hidden = Boolean(race);
  byId("race-lobby").hidden = !race;
  byId("race-back").hidden = Boolean(race) || racePage === "menu";
  const status = byId("race-status");
  const anchor = race ? byId("race-lobby").querySelector(".race-lobby-header") : byId("race-entry");
  if (anchor.nextElementSibling !== status) anchor.after(status);
  for (const panel of byId("race-entry").querySelectorAll("[data-race-view]")) {
    panel.hidden = panel.dataset.raceView !== racePage;
  }
}

function animateRaceMotion(element, frames, duration) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const motion of element.getAnimations()) motion.cancel();
  element.animate(frames, { duration, easing: "cubic-bezier(.23, 1, .32, 1)" });
}

function setRacePage(page, pointer = false) {
  if (racePage === page) return;
  for (const motion of activeRacePanel().getAnimations()) motion.cancel();
  leaveRace();
  racePage = page;
  syncRaceLayout();
  renderRaceSongOptions();
  refreshPublicRooms();
  window.scrollTo(0, 0);
  focusRacePanel();
  if (pointer) {
    const shift = page === "menu" ? -8 : 8;
    animateRaceMotion(activeRacePanel(), [{ opacity: .65, transform: `translateX(${shift}px)` }, { opacity: 1, transform: "none" }], 180);
  }
}

function showRaceSettings(from) {
  settingsReturn = from;
  byId("player-name").value = raceName;
  byId("settings-status").textContent = "";
  showPage("settings");
}

function renderRaceSongOptions() {
  const picker = byId("race-song");
  const selection = picker.value;
  const options = savedSongs.filter(songIsReadOnly).map(({ id, title, artist }) => new Option(`${title} — ${artist}`, id));
  picker.replaceChildren(...(options.length ? options : [new Option("No bundled songs", "")]));
  if (options.some(({ value }) => value === selection)) picker.value = selection;
  byId("race-player-name").textContent = raceName ? `Playing as ${raceName}` : "Set a username to play online.";
  byId("race-song-help").textContent = options.length
    ? "Everyone needs the same song in their library."
    : "Import a bundle or export songs from Library to host.";
  picker.disabled = !options.length;
  byId("race-import").hidden = !raceNeedsBundle && (racePage !== "host" || options.length > 0);
  byId("race-import").disabled = racePending;
  byId("create-race").disabled = racePending || !options.length;
  byId("race-join").querySelector("button").disabled = racePending;
  for (const join of byId("public-rooms").querySelectorAll("button")) join.disabled = racePending;
}

async function raceCommand(command, fields, token) {
  const sent = performance.now();
  let response;
  try {
    response = await fetch("/api/race", {
      method: "POST",
      body: JSON.stringify({ command, ...fields, ...(token ? { token } : {}) })
    });
  } catch {
    throw new Error("Couldn’t reach multiplayer. Check your connection and try again.");
  }
  if (!response.ok) {
    const error = new Error(await response.text());
    error.status = response.status;
    throw error;
  }
  const reply = await response.json();
  return { ...reply, delay: (performance.now() - sent) / 2 };
}

function renderPublicRooms(rooms, message) {
  const list = byId("public-rooms");
  const status = byId("public-rooms-status");
  status.hidden = Boolean(rooms.length);
  status.textContent = message;
  const remaining = new Map(Array.from(list.children, (row) => [row.dataset.code, row]));
  for (const [index, room] of rooms.entries()) {
    let row = remaining.get(room.code);
    if (!row) {
      row = document.createElement("li");
      row.dataset.code = room.code;
      row.innerHTML = '<div><strong dir="auto"></strong><small dir="auto"></small></div><button type="button" class="secondary">Join</button>';
      row.lastElementChild.addEventListener("click", () => openRace("join", room.code));
    }
    remaining.delete(room.code);
    const [title, detail] = row.firstElementChild.children;
    title.textContent = room.title;
    detail.textContent = `${room.artist} · Standard · ${difficulties[room.difficulty].label} · ${raceRankingLabel(room.ranking)} · ${room.host} · ${room.player_count}/${room.capacity}`;
    const join = row.lastElementChild;
    join.setAttribute("aria-label", `Join ${room.title}, hosted by ${room.host}`);
    join.disabled = racePending;
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
  }
  for (const row of remaining.values()) {
    if (row.contains(document.activeElement)) byId("public-rooms-title").focus();
    row.remove();
  }
}

async function refreshPublicRooms() {
  clearTimeout(publicRoomsTimer);
  const visible = () => racePage === "public" && !race && !byId("multiplayer").hidden;
  if (!visible() || publicRoomsPending) return;
  publicRoomsPending = true;
  try {
    const { public_rooms: rooms } = await raceCommand("list_public");
    if (visible()) renderPublicRooms(rooms, "No public rooms are open.");
  } catch {
    if (visible()) renderPublicRooms([], "Couldn’t load public rooms. Retrying…");
  } finally {
    publicRoomsPending = false;
    if (visible()) publicRoomsTimer = setTimeout(refreshPublicRooms, 3500);
  }
}

function raceSongHash(song) {
  if (song.raceHash) return song.raceHash;
  if (!localRaceHashes.has(song)) {
    localRaceHashes.set(song, identifySong(song).catch((error) => {
      localRaceHashes.delete(song);
      throw error;
    }));
  }
  return localRaceHashes.get(song);
}

function showRaceRoom(snapshot, delay) {
  const active = race;
  active.snapshot = snapshot;
  clearTimeout(publicRoomsTimer);
  if (byId("race-lobby").hidden) syncRaceLayout();
  const host = snapshot.host_id === active.id;
  const countdown = snapshot.starts_in_ms;
  const start = byId("race-start");
  start.hidden = !host;
  start.disabled = active.starting || countdown !== null || snapshot.players.length < 2;
  byId("race-track").textContent = snapshot.track.title;
  byId("race-track-details").textContent = `${snapshot.track.artist} · Standard · ${difficulties[snapshot.track.difficulty].label} · ${raceRankingLabel(snapshot.ranking)} · ${snapshot.public ? "Public" : "Code only"}`;
  byId("lobby-code").textContent = snapshot.code;

  const roster = byId("race-roster");
  const rosterKey = snapshot.players.map(({ id, name }) => `${id}:${name}`).join("\n");
  if (active.rosterKey !== rosterKey) {
    active.rosterKey = rosterKey;
    roster.replaceChildren(...snapshot.players.map(({ id, name }) => {
      const row = document.createElement("li");
      const label = document.createElement("strong");
      label.dir = "auto";
      label.textContent = name;
      const role = document.createElement("span");
      role.textContent = id === snapshot.host_id ? (id === active.id ? "You · Host" : "Host") : (id === active.id ? "You" : "Ready");
      row.append(label, role);
      return row;
    }));
  }
  if (countdown === null && active.deadline === undefined) {
    const waiting = snapshot.public ? "Waiting for someone to join this public room." : "Share the room code to invite a player.";
    raceStatus(snapshot.players.length < 2 ? waiting
      : host ? "Everyone is ready. Start when you’re ready." : "Waiting for the host to start.");
  } else if (countdown !== null && active.deadline === undefined) {
    active.deadline = performance.now() + countdown - delay;
    tickRaceStart(active);
  }
  if (active.launched) drawRacePositions(active);
}

function tickRaceStart(active) {
  if (race !== active) return;
  const remaining = active.deadline - performance.now();
  if (remaining > 0) {
    const message = `Race starts in ${Math.ceil(remaining / 1000)}…`;
    const view = byId("race-status");
    if (view.textContent !== message) {
      raceStatus(message, false, true);
      animateRaceMotion(view, [{ opacity: .55, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], 190);
    }
    active.startTimer = setTimeout(() => tickRaceStart(active), (remaining % 1000 || 1000) + 10);
    return;
  }
  active.launched = true;
  byId("race-positions").replaceChildren();
  byId("race-connection").textContent = "";
  openPreparedTrack({ ...active.prepared, race: true });
  drawRacePositions(active);
}

function drawRacePositions(active) {
  const list = byId("race-positions");
  const { players, track, ranking } = active.snapshot;
  const timed = ranking === "time";
  const finished = players.every((player) => player.finished_ms !== null || !player.connected);
  const metric = timed && !finished ? `Fastest time · ${clock(Math.max(0, performance.now() - active.deadline) / 1000)}`
    : raceRankingLabel(ranking);
  const rankingLabel = byId("race-ranking-label");
  if (rankingLabel.textContent !== metric) rankingLabel.textContent = metric;
  list.classList.toggle("time-ranked", timed);
  for (const [rank, player] of players.entries()) {
    let row = list.querySelector(`[data-player="${player.id}"]`);
    if (!row) {
      row = document.createElement("li");
      row.dataset.player = player.id;
      row.classList.toggle("race-self", player.id === active.id);
      row.innerHTML = '<strong><span dir="auto"></span><small hidden>You</small></strong><span class="race-meter" aria-hidden="true"><i></i></span><span class="race-distance"></span><span class="race-score"></span>';
      list.append(row);
    }
    const mine = player.id === active.id;
    const completion = mine ? active.progress.completed : player.completed;
    const position = mine ? active.progress.position : player.position;
    const score = mine ? active.progress.score : player.score;
    const percent = Math.min(1, (completion + position / 1000) / track.clips);
    const [label, meter, distance, points] = row.children;
    label.title = player.name;
    label.firstElementChild.textContent = player.name;
    label.lastElementChild.hidden = !mine;
    meter.firstElementChild.style.transform = `scaleX(${percent})`;
    row.classList.toggle("has-finished", player.finished_ms !== null);
    distance.textContent = player.finished_ms !== null ? finishTime(player.finished_ms)
      : player.connected ? `${completion} / ${track.clips} lines` : "Left";
    points.textContent = `${number.format(score)} pts`;
    if (list.children[rank] !== row) list.insertBefore(row, list.children[rank] ?? null);
  }
  list.tabIndex = list.scrollHeight > list.clientHeight ? 0 : -1;
  const mine = players.find(({ id }) => id === active.id);
  if (mine && mine.finished_ms !== null && active.progress.completed === track.clips) {
    const text = finished ? `Race complete · ${players.findIndex(({ id }) => id === active.id) + 1} of ${players.length}`
      : "You finished. Waiting for the other players.";
    if (byId("race-finish").textContent !== text) byId("race-finish").textContent = text;
    byId("race-finish").hidden = false;
  }
}

async function pollRace(active) {
  if (race !== active || active.polling) return;
  active.polling = true;
  const progress = active.progress;
  try {
    const { room, delay } = await raceCommand("update", { code: active.snapshot.code, ...progress }, active.token);
    if (race !== active) return;
    byId("race-connection").textContent = "";
    showRaceRoom(room, delay);
  } catch (error) {
    if (race !== active) return;
    if ([401, 404].includes(error.status)) {
      leaveRace(false);
      leavePractice("multiplayer");
      raceStatus(error.message, true);
      return;
    }
    if (active.launched) byId("race-connection").textContent = "Reconnecting…";
    else raceStatus(error.message, true);
  } finally {
    active.polling = false;
    if (race === active) {
      clearTimeout(active.pollTimer);
      active.pollTimer = setTimeout(() => pollRace(active), active.progress === progress ? 450 : 0);
    }
  }
}

function setRacePosition(fraction) {
  if (!race?.launched) return;
  race.progress.position = Math.min(999, Math.floor(fraction * 1000));
}

function publishRaceProgress(completed, score) {
  if (!race?.launched) return;
  race.progress = { completed, position: 0, score };
  if (completed === race.snapshot.track.clips) {
    race.progress.finished_ms = Math.max(0, Math.round(performance.now() - race.deadline));
  }
  drawRacePositions(race);
  clearTimeout(race.pollTimer);
  pollRace(race);
}

function leaveRace(notify = true) {
  raceRevision++;
  racePending = false;
  const previous = race;
  race = undefined;
  if (previous) {
    clearTimeout(previous.pollTimer);
    clearTimeout(previous.startTimer);
    if (notify) raceCommand("leave", { code: previous.snapshot.code }, previous.token).catch(() => {});
  }
  syncRaceLayout();
  raceNeedsBundle = false;
  byId("race-finish").textContent = "";
  raceStatus("");
}

async function openRace(command, listedCode) {
  if (racePending || race) return;
  if (!raceName) {
    showRaceSettings("multiplayer");
    return;
  }
  const revision = ++raceRevision;
  racePending = true;
  raceNeedsBundle = false;
  renderRaceSongOptions();
  context.resume().catch(() => {});
  try {
    let prepared;
    let reply;
    if (command === "host") {
      const entry = savedSongs.find(({ id }) => String(id) === byId("race-song").value);
      if (!songIsReadOnly(entry)) throw new Error("Choose a bundled song from your library.");
      const difficulty = byId("race-difficulty").value;
      const isPublic = byId("race-access").querySelector(":checked").value === "public";
      const ranking = byId("race-ranking").querySelector(":checked").value;
      raceStatus("Preparing song…");
      const [track, hash] = await Promise.all([
        prepareSession(entry, difficulty, "standard"),
        raceSongHash(entry)
      ]);
      if (revision !== raceRevision) return;
      prepared = track;
      const { title, artist } = entry;
      reply = await raceCommand("host", {
        name: raceName, bundled: true, public: isPublic, ranking,
        track: { hash, title, artist, difficulty, clips: track.chunks.length }
      });
    } else {
      const code = listedCode ?? byId("race-code").value.trim().toUpperCase();
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw new Error("Enter the six-character room code.");
      raceStatus("Finding room…");
      const { room } = await raceCommand("inspect", { code });
      if (revision !== raceRevision) return;
      const { hash, title, artist, difficulty } = room.track;
      let entry = savedSongs.find(({ raceHash }) => raceHash === hash);
      if (!entry) {
        raceStatus(`Looking for “${title}” in your library…`);
        const candidates = savedSongs.filter((song) => !song.raceHash);
        const matchesName = (song) => Number(song.title === title && song.artist === artist);
        candidates.sort((a, b) => matchesName(b) - matchesName(a));
        for (const song of candidates) {
          const candidateHash = await raceSongHash(song).catch(() => undefined);
          if (revision !== raceRevision) return;
          if (candidateHash === hash) {
            entry = song;
            break;
          }
        }
      }
      if (!entry) {
        raceNeedsBundle = true;
        throw new Error(`The room is playing “${title}” by ${artist}. Import the host’s bundle to join.`);
      }
      raceStatus("Preparing song…");
      prepared = await prepareSession(entry, difficulty, "standard");
      if (revision !== raceRevision) return;
      reply = await raceCommand("join", { code, name: raceName, hash, clips: prepared.chunks.length, ranking: room.ranking ?? "points" });
    }
    if (revision !== raceRevision) {
      raceCommand("leave", { code: reply.room.code }, reply.token).catch(() => {});
      return;
    }
    race = { prepared, id: reply.player_id, token: reply.token, progress: { completed: 0, position: 0, score: 0 } };
    showRaceRoom(reply.room, reply.delay);
    byId("race-track").focus();
    pollRace(race);
  } catch (error) {
    if (revision === raceRevision) raceStatus(error.message, true);
  } finally {
    if (revision === raceRevision) {
      racePending = false;
      renderRaceSongOptions();
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  byId("open-multiplayer").addEventListener("click", (event) => {
    racePage = "menu";
    showPage("multiplayer");
    if (event.detail) {
      animateRaceMotion(document.querySelector(".race-preview"),
        [{ opacity: .65, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], 220);
    }
  });
  for (const button of byId("race-entry").querySelectorAll("[data-race-open]")) {
    button.addEventListener("click", (event) => setRacePage(button.dataset.raceOpen, event.detail > 0));
  }
  byId("race-back").addEventListener("click", (event) => setRacePage("menu", event.detail > 0));
  byId("open-settings").addEventListener("click", () => showRaceSettings("menu"));
  byId("race-settings").addEventListener("click", () => {
    leaveRace();
    showRaceSettings("multiplayer");
  });
  byId("settings-back").addEventListener("click", () => showPage(settingsReturn));
  byId("player-settings").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = byId("player-name").value.trim();
    const report = byId("settings-status");
    if (!name || [...name].length > 24 || /\p{Cc}/u.test(name)) {
      report.textContent = "Enter a username of up to 24 characters.";
      report.classList.add("error");
      return;
    }
    try {
      localStorage.setItem("molo-typer-username", name);
      raceName = name;
      byId("player-name").value = name;
      report.textContent = "Username saved.";
      report.classList.remove("error");
    } catch {
      report.textContent = "The username couldn’t be saved.";
      report.classList.add("error");
    }
  });
  byId("race-import").addEventListener("click", () => openManager("multiplayer"));
  byId("race-host").addEventListener("submit", (event) => { event.preventDefault(); openRace("host"); });
  byId("race-join").addEventListener("submit", (event) => { event.preventDefault(); openRace("join"); });
  byId("race-ranking").addEventListener("change", (event) => {
    byId("race-ranking-help").textContent = event.target.value === "time"
      ? "The fastest finish wins." : "The highest score wins.";
  });
  byId("race-access").addEventListener("change", (event) => {
    byId("race-access-help").textContent = event.target.value === "public"
      ? "Listed in Multiplayer. Anyone with this song can join."
      : "Only players with the room code can join.";
  });
  byId("race-leave").addEventListener("click", () => {
    leaveRace();
    renderRaceSongOptions();
    refreshPublicRooms();
    focusRacePanel();
  });
  byId("copy-race-code").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(race.snapshot.code);
      if (race?.deadline === undefined) raceStatus("Room code copied.");
    } catch {
      raceStatus("Couldn’t copy the code. Read it next to the song title.", true);
    }
  });
  byId("race-start").addEventListener("click", async () => {
    const active = race;
    active.starting = true;
    byId("race-start").disabled = true;
    try {
      const { room, delay } = await raceCommand("start", { code: active.snapshot.code }, active.token);
      if (race === active) showRaceRoom(room, delay);
    } catch (error) {
      if (race === active) raceStatus(error.message, true);
    } finally {
      active.starting = false;
      if (race === active && active.deadline === undefined) byId("race-start").disabled = false;
    }
  });
});
