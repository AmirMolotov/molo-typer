"use strict";

// The local Rust codec accepts and returns this manifest and its original file bytes.
const bundleMarker = "MOLOBND1";
const bundleHeaderSize = 12;
const bundleManifestLimit = 4 * 1024 * 1024;
const bundleEncoder = new TextEncoder();
const bundleDecoder = new TextDecoder("utf-8", { fatal: true });
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

function normalizeLyricLanguages(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.slice(0, 12).flatMap((value) => {
    if (typeof value !== "string" || value.length > 35) return [];
    try {
      return Intl.getCanonicalLocales(value.trim());
    } catch {
      return [];
    }
  }))];
}

function lyricLanguageLabel(values) {
  return normalizeLyricLanguages(values).map((tag) => languageNames.of(tag)).join(", ");
}

function bundlePayload(songs) {
  const manifest = bundleEncoder.encode(JSON.stringify(songs.map((song) => ({
    title: song.title,
    artist: song.artist,
    addedAt: song.addedAt,
    bpm: song.bpm,
    lyricLanguages: song.lyricLanguages,
    audioSize: song.audio.size,
    lyricsSize: song.lyrics.size,
    coverSize: song.cover?.size ?? 0,
    coverType: song.cover?.type ?? ""
  }))));
  if (manifest.length > bundleManifestLimit) throw new Error("Select fewer songs for this bundle.");
  const size = songs.reduce((total, song) => total + song.audio.size + song.lyrics.size + (song.cover?.size ?? 0),
    manifest.length + bundleHeaderSize);
  if (size > 256 * 1024 * 1024) throw new Error("Export fewer songs to keep the bundle under 256 MiB.");
  const header = new Uint8Array(bundleHeaderSize);
  header.set(bundleEncoder.encode(bundleMarker));
  new DataView(header.buffer).setUint32(8, manifest.length, true);
  return new Blob([header, manifest, ...songs.flatMap(({ audio, lyrics, cover }) =>
    cover ? [audio, lyrics, cover] : [audio, lyrics])], { type: "application/octet-stream" });
}

async function bundleRequest(action, data) {
  const response = await fetch(`/api/bundle/${action}`, { method: "POST", body: data });
  if (!response.ok) throw new Error(await response.text());
  return response;
}

async function makeSongBundle(songs) {
  return (await bundleRequest("encode", bundlePayload(songs))).blob();
}

async function identifySong(song) {
  return (await bundleRequest("song-hash", bundlePayload([song]))).text();
}

async function readSongBundle(file) {
  let payload;
  if (file.size > 256 * 1024 * 1024 + 41) throw new Error("This bundle exceeds 256 MiB.");
  try {
    payload = await (await bundleRequest("decode", file)).blob();
  } catch (error) {
    throw new Error(`“${file.name}” couldn’t be opened. ${error.message}`);
  }
  const invalid = () => new Error(`“${file.name}” isn’t a complete Molo Typer song bundle.`);
  if (payload.size < bundleHeaderSize) throw invalid();
  const header = await payload.slice(0, bundleHeaderSize).arrayBuffer();
  const marker = new Uint8Array(header, 0, 8);
  if (String.fromCharCode(...marker) !== bundleMarker) throw invalid();
  const manifestSize = new DataView(header).getUint32(8, true);
  let offset = bundleHeaderSize + manifestSize;
  if (!manifestSize || manifestSize > bundleManifestLimit || offset >= payload.size) throw invalid();

  let manifest;
  try {
    manifest = JSON.parse(bundleDecoder.decode(await payload.slice(bundleHeaderSize, offset).arrayBuffer()));
  } catch {
    throw invalid();
  }
  if (!Array.isArray(manifest) || !manifest.length) throw invalid();

  function readPart(size, type) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > payload.size - offset) throw invalid();
    const part = payload.slice(offset, offset + size, type);
    offset += size;
    return part;
  }

  const songs = manifest.map((entry) => {
    if (!entry || typeof entry.title !== "string" || !entry.title.trim() || entry.title.length > 200 ||
        typeof entry.artist !== "string" || !entry.artist.trim() || entry.artist.length > 200) throw invalid();
    const { title, artist, addedAt, bpm, audioSize, lyricsSize, coverSize, coverType, contentHash, raceHash } = entry;
    const song = {
      title,
      artist,
      contentHash,
      raceHash,
      audio: readPart(audioSize, "audio/mpeg"),
      lyrics: readPart(lyricsSize, "text/plain")
    };
    if (Number.isSafeInteger(addedAt) && addedAt >= 0 && addedAt <= 8.64e15) song.addedAt = addedAt;
    if (bpm === null || (Number.isFinite(bpm) && bpm > 0)) song.bpm = bpm;
    const languages = normalizeLyricLanguages(entry.lyricLanguages);
    if (languages.length) song.lyricLanguages = languages;
    if (coverSize !== 0) {
      const imageType = ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(coverType) ? coverType : "";
      song.cover = readPart(coverSize, imageType);
    }
    return song;
  });
  if (offset !== payload.size) throw invalid();
  return songs;
}
