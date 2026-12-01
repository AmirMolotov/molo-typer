"use strict";

let race;
let raceRevision = 0;
let racePending = false;
let settingsReturn = "menu";
let raceName = localStorage.getItem("molo-typer-username") ?? "";

function raceStatus(message, error = false) {
  const view = byId("race-status");
  if (view.textContent !== message) view.textContent = message;
  view.classList.toggle("error", error);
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
  const options = savedSongs.map(({ id, title, artist }) => new Option(`${title} — ${artist}`, id));
  picker.replaceChildren(...(options.length ? options : [new Option("No saved songs", "")]));
  if (options.some(({ value }) => value === selection)) picker.value = selection;
  byId("race-player-name").textContent = raceName ? `Playing as ${raceName}` : "Set a username to play online.";
  byId("race-song-help").textContent = options.length
    ? "Everyone needs the same audio and timed lyrics in their library."
    : "Add a song or import a bundle in Library.";
  picker.disabled = !options.length;
  byId("create-race").disabled = racePending || !options.length;
  byId("race-join").querySelector("button").disabled = racePending;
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

function showRaceRoom(snapshot, delay) {
  const active = race;
  active.snapshot = snapshot;
  byId("race-entry").hidden = byId("race-settings").hidden = true;
  byId("race-lobby").hidden = false;
  const host = snapshot.host_id === active.id;
  const countdown = snapshot.starts_in_ms;
  const start = byId("race-start");
  start.hidden = !host;
  start.disabled = active.starting || countdown !== null || snapshot.players.length < 2;
  byId("race-track").textContent = snapshot.track.title;
  byId("race-track-details").textContent = `${snapshot.track.artist} · ${difficulties[snapshot.track.difficulty].label}`;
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
    raceStatus(snapshot.players.length < 2 ? "Share the room code to invite a player."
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
    raceStatus(`Race starts in ${Math.ceil(remaining / 1000)}…`);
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
  const { players, track } = active.snapshot;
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
    distance.textContent = player.finished_ms !== null ? finishTime(player.finished_ms)
      : player.connected ? `${completion} / ${track.clips} lines` : "Left";
    points.textContent = `${number.format(score)} pts`;
    if (list.children[rank] !== row) list.insertBefore(row, list.children[rank] ?? null);
  }
  list.tabIndex = list.scrollHeight > list.clientHeight ? 0 : -1;
  const mine = players.find(({ id }) => id === active.id);
  if (mine && mine.finished_ms !== null && active.progress.completed === track.clips) {
    const finished = players.every((player) => player.finished_ms !== null || !player.connected);
    const text = finished ? `Race complete · ${players.findIndex(({ id }) => id === active.id) + 1} of ${players.length}`
      : "You finished. Waiting for the other players.";
    if (byId("race-finish").textContent !== text) byId("race-finish").textContent = text;
    byId("race-finish").hidden = false;
  }
}

async function pollRace(active) {
  if (race !== active || active.polling) return;
  active.polling = true;
  try {
    const { room, delay } = await raceCommand("update", { code: active.snapshot.code, ...active.progress }, active.token);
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
      active.pollTimer = setTimeout(() => pollRace(active), 450);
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
  byId("race-entry").hidden = byId("race-settings").hidden = false;
  byId("race-lobby").hidden = byId("race-import").hidden = true;
  byId("race-finish").textContent = "";
  raceStatus("");
}

async function openRace(command) {
  if (racePending || race) return;
  if (!raceName) {
    showRaceSettings("multiplayer");
    return;
  }
  const revision = ++raceRevision;
  racePending = true;
  renderRaceSongOptions();
  byId("race-import").hidden = true;
  context.resume().catch(() => {});
  try {
    let prepared;
    let reply;
    if (command === "host") {
      const entry = savedSongs.find(({ id }) => String(id) === byId("race-song").value);
      if (!entry) throw new Error("Choose a song from your library.");
      const difficulty = byId("race-difficulty").value;
      raceStatus("Preparing song…");
      const [track, hash] = await Promise.all([
        prepareSession(entry, difficulty, "standard"),
        entry.raceHash ?? identifySong(entry)
      ]);
      if (revision !== raceRevision) return;
      prepared = track;
      const { title, artist } = entry;
      reply = await raceCommand("host", { name: raceName, track: { hash, title, artist, difficulty, clips: track.chunks.length } });
    } else {
      const code = byId("race-code").value.trim().toUpperCase();
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw new Error("Enter the six-character room code.");
      raceStatus("Finding room…");
      const { room } = await raceCommand("inspect", { code });
      if (revision !== raceRevision) return;
      const { hash, title, artist, difficulty } = room.track;
      let entry = savedSongs.find(({ raceHash }) => raceHash === hash);
      if (!entry) {
        raceStatus(`Looking for “${title}” in your library…`);
        for (const song of savedSongs.filter((song) => !song.raceHash && song.title === title && song.artist === artist)) {
          if (await identifySong(song) === hash) {
            entry = song;
            break;
          }
          if (revision !== raceRevision) return;
        }
      }
      if (!entry) {
        byId("race-import").hidden = false;
        throw new Error(`The room is playing “${title}” by ${artist}. Import the host’s bundle to join.`);
      }
      raceStatus("Preparing song…");
      prepared = await prepareSession(entry, difficulty, "standard");
      if (revision !== raceRevision) return;
      reply = await raceCommand("join", { code, name: raceName, hash, clips: prepared.chunks.length });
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
  byId("open-multiplayer").addEventListener("click", () => showPage("multiplayer"));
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
  byId("race-leave").addEventListener("click", () => { leaveRace(); byId("race-code").focus(); });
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
