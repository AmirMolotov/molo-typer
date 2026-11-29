"use strict";

// A bundle stores a UTF-8 manifest followed by each song's audio, lyrics and optional cover.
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

function makeSongBundle(songs) {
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
  const header = new Uint8Array(bundleHeaderSize);
  header.set(bundleEncoder.encode(bundleMarker));
  new DataView(header.buffer).setUint32(8, manifest.length, true);
  return new Blob([header, manifest, ...songs.flatMap(({ audio, lyrics, cover }) =>
    cover ? [audio, lyrics, cover] : [audio, lyrics])], { type: "application/octet-stream" });
}

async function readSongBundle(file) {
  const invalid = () => new Error(`“${file.name}” isn’t a complete Molo Typer song bundle.`);
  if (file.size < bundleHeaderSize) throw invalid();
  const header = await file.slice(0, bundleHeaderSize).arrayBuffer();
  const marker = new Uint8Array(header, 0, 8);
  if (String.fromCharCode(...marker) !== bundleMarker) throw invalid();
  const manifestSize = new DataView(header).getUint32(8, true);
  let offset = bundleHeaderSize + manifestSize;
  if (!manifestSize || manifestSize > bundleManifestLimit || offset >= file.size) throw invalid();

  let manifest;
  try {
    manifest = JSON.parse(bundleDecoder.decode(await file.slice(bundleHeaderSize, offset).arrayBuffer()));
  } catch {
    throw invalid();
  }
  if (!Array.isArray(manifest) || !manifest.length) throw invalid();

  function readPart(size, type) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > file.size - offset) throw invalid();
    const part = file.slice(offset, offset + size, type);
    offset += size;
    return part;
  }

  const songs = manifest.map((entry) => {
    if (!entry || typeof entry.title !== "string" || !entry.title.trim() || entry.title.length > 200 ||
        typeof entry.artist !== "string" || !entry.artist.trim() || entry.artist.length > 200) throw invalid();
    const { title, artist, addedAt, bpm, audioSize, lyricsSize, coverSize, coverType } = entry;
    const song = {
      title,
      artist,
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
  if (offset !== file.size) throw invalid();
  return songs;
}
