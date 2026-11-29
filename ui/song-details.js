"use strict";

{
  const search = byId("find-song-details");
  const status = byId("song-details-status");
  const results = byId("song-details-results");
  const releaseId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  let processing = false;
  let revision = 0;

  function report(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function updateControls() {
    search.disabled = processing || busy;
    for (const button of results.querySelectorAll("button")) button.disabled = processing || busy;
  }

  async function fetchCover(song) {
    const signal = AbortSignal.timeout(7000);
    for (const [group, id] of [["release", song.coverRelease], ["release-group", song.coverGroup]]) {
      if (typeof id !== "string" || !releaseId.test(id)) continue;
      const response = await fetch(`https://coverartarchive.org/${group}/${id}/front-250`, { credentials: "omit", signal });
      if (response.status === 404) continue;
      if (!response.ok) throw new Error("Cover request failed.");
      const image = await response.blob();
      if (!imageTypes.includes(image.type) || !image.size || image.size > 5 * 1024 * 1024) continue;
      const preview = await createImageBitmap(image);
      preview.close();
      return new File([image], "Cover Art Archive", { type: image.type });
    }
  }

  async function useMatch(song) {
    if (processing || busy) return;
    processing = true;
    const selected = ++revision;
    updateControls();
    report("Looking up the cover…");
    let coverArt;
    let coverUnavailable = false;
    try {
      coverArt = await fetchCover(song);
    } catch {
      coverUnavailable = true;
    }
    if (selected !== revision || !editorDetails.open) return;
    songName.value = song.title.slice(0, songName.maxLength);
    artistName.value = song.artist.slice(0, artistName.maxLength);
    delete songName.dataset.autofill;
    delete artistName.dataset.autofill;
    if (coverArt) setCover(coverArt);
    editorDirty = true;
    processing = false;
    results.replaceChildren();
    report(coverArt ? "Title, artist, and cover added." : coverUnavailable ?
      "Title and artist added. The cover couldn’t be loaded." : "Title and artist added. No cover was found for this release.");
    updateSetup();
    search.focus();
  }

  async function searchDetails() {
    if (processing || busy) return;
    const title = songName.value.trim();
    if (!title) {
      report("Enter a song name to search.", true);
      songName.focus();
      return;
    }
    const active = ++revision;
    const artist = artistName.value.trim();
    const length = Number.isFinite(editorAudio.duration) ? Math.round(editorAudio.duration * 1000) : undefined;
    processing = true;
    results.replaceChildren();
    updateControls();
    report("Searching MusicBrainz…");
    try {
      const matches = await host("find_song", { title, artist, length });
      if (active !== revision) return;
      for (const match of matches) {
        const row = document.createElement("li");
        const info = document.createElement("div");
        info.dir = "auto";
        const name = document.createElement("strong");
        name.textContent = match.title;
        const details = document.createElement("span");
        details.textContent = [match.artist, match.release, match.length && clock(match.length / 1000)].filter(Boolean).join(" · ");
        info.append(name, details);
        const use = document.createElement("button");
        use.type = "button";
        use.className = "secondary";
        use.textContent = "Use match";
        use.setAttribute("aria-label", `Use details for ${match.title} by ${match.artist}`);
        use.addEventListener("click", () => useMatch(match));
        row.append(info, use);
        results.append(row);
      }
      report(matches.length ? "" : "No matches found. Check the spelling or search by title alone.");
    } catch (error) {
      if (active === revision) report(error.message, true);
    } finally {
      if (active === revision) {
        processing = false;
        updateControls();
      }
    }
  }

  search.addEventListener("click", searchDetails);
  for (const field of [songName, artistName]) field.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      searchDetails();
    }
  });
  editorDetails.addEventListener("close", () => {
    revision++;
    processing = false;
    results.replaceChildren();
    report("");
    updateControls();
  });
  document.addEventListener("editorstatechange", updateControls);
}
