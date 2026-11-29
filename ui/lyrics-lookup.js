"use strict";

{
  const dialog = byId("lyrics-lookup");
  const open = byId("editor-find-lyrics");
  const track = byId("lyrics-lookup-track");
  const artist = byId("lyrics-lookup-artist");
  const search = byId("lyrics-lookup-search");
  const status = byId("lyrics-lookup-status");
  const results = byId("lyrics-lookup-results");
  let request;

  function report(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function useLyrics(text, timed) {
    if (editorLyrics.value.trim() && !window.confirm("Replace the lyrics currently in the editor?")) return;
    editorLyrics.value = text;
    editorLyrics.setSelectionRange(0, 0);
    loadedLyrics = editorLyrics.value;
    editorDirty = true;
    dialog.close();
    updateSetup();
    sourceStatus(timed ? "Timed lyrics loaded. Check that the timing matches your audio." : "Plain lyrics loaded. Set the line times in Sync lines.");
  }

  function renderResult(item, duration) {
    const timed = typeof item.syncedLyrics === "string" && Boolean(item.syncedLyrics.trim());
    const row = document.createElement("li");
    const description = document.createElement("div");
    const title = document.createElement("strong");
    const metadata = document.createElement("span");
    const notes = [item.artistName, item.albumName, Number.isFinite(item.duration) && clock(item.duration)];
    notes.push(timed ? "Timed lyrics" : "Plain lyrics");
    if (timed && Number.isFinite(item.duration) && Math.abs(item.duration - duration) > 2) notes.push("Different audio length");
    description.dir = "auto";
    title.textContent = item.trackName;
    metadata.textContent = notes.filter(Boolean).join(" · ");
    description.append(title, metadata);
    const use = document.createElement("button");
    use.type = "button";
    use.className = "secondary";
    use.textContent = "Use lyrics";
    use.setAttribute("aria-label", `Use lyrics for ${item.trackName} by ${item.artistName}`);
    use.addEventListener("click", () => useLyrics(timed ? item.syncedLyrics : item.plainLyrics, timed));
    row.append(description, use);
    return row;
  }

  async function lookupLyrics() {
    if (!track.value.trim()) {
      report("Enter the song title to search.", true);
      track.focus();
      return;
    }
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const query = new URLSearchParams({ track_name: track.value.trim() });
    if (artist.value.trim()) query.set("artist_name", artist.value.trim());
    report("Searching LRCLIB…");
    results.replaceChildren();
    search.disabled = true;
    try {
      const response = await fetch(`https://lrclib.net/api/search?${query}`, {
        headers: { "Lrclib-Client": "Molo Typer (https://github.com/AmirMolotov/molo-typer)" },
        credentials: "omit",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
      });
      if (!response.ok) throw new Error("LRCLIB couldn’t finish this search.");
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error("LRCLIB returned unreadable results.");
      if (controller.signal.aborted) return;
      const duration = editorAudio.duration;
      const distance = (result) => Number.isFinite(duration) && Number.isFinite(result.duration) ?
        Math.abs(duration - result.duration) : Infinity;
      const matches = data.filter((item) => item && typeof item.trackName === "string" &&
        [item.syncedLyrics, item.plainLyrics].some((text) => typeof text === "string" && text.trim()))
        .sort((first, second) => distance(first) - distance(second))
        .slice(0, 8);
      results.replaceChildren(...matches.map((item) => renderResult(item, duration)));
      report(matches.length ? "" : "No lyrics found. Try another spelling or leave the artist blank.");
    } catch {
      if (!controller.signal.aborted) report("Couldn’t reach LRCLIB. Try again in a moment.", true);
    } finally {
      if (request === controller) search.disabled = false;
    }
  }

  open.addEventListener("click", () => {
    track.value = editingSong?.title ?? songName.value;
    artist.value = editingSong?.artist === "Unknown artist" ? "" : editingSong?.artist ?? artistName.value;
    report("");
    results.replaceChildren();
    dialog.showModal();
  });
  byId("lyrics-lookup-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => request?.abort());
  search.addEventListener("click", lookupLyrics);
  for (const input of [track, artist]) input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      lookupLyrics();
    }
  });
  document.addEventListener("editorstatechange", () => { open.disabled = busy; });
}
