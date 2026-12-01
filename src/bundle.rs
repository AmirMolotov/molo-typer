use flate2::{Compression, bufread::ZlibDecoder, write::ZlibEncoder};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

const LEGACY: &[u8] = b"MOLOBND1";
const CURRENT: &[u8] = b"MOLOBND2";
const MANIFEST_LIMIT: usize = 4 * 1024 * 1024;
pub const BUNDLE_LIMIT: usize = 256 * 1024 * 1024;
const INVALID: &str = "This isn't a complete Molo Typer song bundle.";
const TOO_LARGE: &str = "The bundle exceeds 256 MiB. Export fewer songs at a time.";

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Song {
    title: String,
    artist: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    added_at: Option<u64>,
    #[serde(default)]
    bpm: Option<f64>,
    #[serde(default)]
    lyric_languages: Vec<String>,
    audio_size: usize,
    lyrics_size: usize,
    cover_size: usize,
    #[serde(default)]
    cover_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    content_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    race_hash: Option<String>,
}

fn part<'a>(input: &mut &'a [u8], size: usize) -> Result<&'a [u8], &'static str> {
    let (part, rest) = input.split_at_checked(size).ok_or(INVALID)?;
    *input = rest;
    Ok(part)
}

fn parse(input: &[u8]) -> Result<(Vec<Song>, &[u8]), &'static str> {
    let mut payload = input.strip_prefix(LEGACY).ok_or(INVALID)?;
    let len = u32::from_le_bytes(part(&mut payload, 4)?.try_into().unwrap()) as usize;
    if len == 0 || len > MANIFEST_LIMIT {
        return Err(INVALID);
    }
    let songs: Vec<Song> = serde_json::from_slice(part(&mut payload, len)?).map_err(|_| INVALID)?;
    if songs.is_empty() || songs.len() > 4096 {
        return Err(INVALID);
    }
    Ok((songs, payload))
}

fn song_hash(audio: &[u8], lyrics: &[u8]) -> String {
    let mut hash = Sha256::new();
    hash.update(b"Molo Typer song v1\0");
    hash.update((audio.len() as u64).to_le_bytes());
    hash.update(audio);
    hash.update(lyrics);
    format!("{:x}", hash.finalize())
}

fn canonicalize(input: &[u8], verify: bool) -> Result<Vec<u8>, &'static str> {
    let (mut songs, payload) = parse(input)?;
    let mut remaining = payload;
    for song in &mut songs {
        if song.title.trim().is_empty()
            || song.title.encode_utf16().count() > 200
            || song.artist.trim().is_empty()
            || song.artist.encode_utf16().count() > 200
            || song.audio_size == 0
            || song.lyrics_size == 0
        {
            return Err(INVALID);
        }
        let audio = part(&mut remaining, song.audio_size)?;
        let lyrics = part(&mut remaining, song.lyrics_size)?;
        let cover = part(&mut remaining, song.cover_size)?;
        let stored_hash = song.content_hash.take();
        let stored_race_hash = song.race_hash.take();
        let race_hash = song_hash(audio, lyrics);
        let mut digest = Sha256::new();
        digest.update(b"Molo Typer bundle song v2\0");
        digest.update(serde_json::to_vec(&song).map_err(|_| INVALID)?);
        digest.update(race_hash.as_bytes());
        digest.update(cover);
        let content_hash = format!("{:x}", digest.finalize());
        if verify
            && (stored_hash.as_deref() != Some(&content_hash)
                || stored_race_hash.as_deref() != Some(&race_hash))
        {
            return Err("A song failed its integrity check.");
        }
        song.content_hash = Some(content_hash);
        song.race_hash = Some(race_hash);
    }
    if !remaining.is_empty() {
        return Err(INVALID);
    }

    let manifest = serde_json::to_vec(&songs).map_err(|_| INVALID)?;
    if manifest.len() > MANIFEST_LIMIT || 12 + manifest.len() + payload.len() > BUNDLE_LIMIT {
        return Err(TOO_LARGE);
    }
    let mut encoded = Vec::with_capacity(12 + manifest.len() + payload.len());
    encoded.extend(LEGACY);
    encoded.extend((manifest.len() as u32).to_le_bytes());
    encoded.extend(manifest);
    encoded.extend(payload);
    Ok(encoded)
}

pub fn encode(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.len() > BUNDLE_LIMIT {
        return Err(TOO_LARGE);
    }
    let raw = canonicalize(input, false)?;
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
    encoder.write_all(&raw).map_err(|_| INVALID)?;
    let compressed = encoder.finish().map_err(|_| INVALID)?;
    let use_compression = compressed.len() < raw.len();
    let mut bundle = Vec::new();
    bundle.extend(CURRENT);
    bundle.push(u8::from(use_compression));
    bundle.extend(Sha256::digest(&raw));
    bundle.extend(if use_compression { compressed } else { raw });
    Ok(bundle)
}

pub fn decode(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.len() > BUNDLE_LIMIT + 41 {
        return Err(TOO_LARGE);
    }
    if input.starts_with(LEGACY) {
        return canonicalize(input, false);
    }
    let mut body = input.strip_prefix(CURRENT).ok_or(INVALID)?;
    let compression = part(&mut body, 1)?[0];
    let checksum = part(&mut body, 32)?;
    let decoded;
    let raw = match compression {
        0 => body,
        1 => {
            let mut reader = ZlibDecoder::new(body).take((BUNDLE_LIMIT + 1) as u64);
            let mut bytes = Vec::new();
            reader.read_to_end(&mut bytes).map_err(|_| INVALID)?;
            if bytes.len() > BUNDLE_LIMIT {
                return Err(TOO_LARGE);
            }
            if reader.into_inner().total_in() != body.len() as u64 {
                return Err(INVALID);
            }
            decoded = bytes;
            &decoded
        }
        _ => return Err(INVALID),
    };
    if raw.len() > BUNDLE_LIMIT {
        return Err(TOO_LARGE);
    }
    if Sha256::digest(raw).as_slice() != checksum {
        return Err("The bundle failed its integrity check. Download it again.");
    }
    canonicalize(raw, true)
}

pub fn identify(input: &[u8]) -> Result<String, &'static str> {
    let (songs, payload) = parse(input)?;
    let [song] = songs.as_slice() else {
        return Err(INVALID);
    };
    if input.len() > BUNDLE_LIMIT || song.audio_size == 0 || song.lyrics_size == 0 {
        return Err(INVALID);
    }
    let (audio, remainder) = payload.split_at_checked(song.audio_size).ok_or(INVALID)?;
    let (lyrics, cover) = remainder
        .split_at_checked(song.lyrics_size)
        .ok_or(INVALID)?;
    if cover.len() != song.cover_size {
        return Err(INVALID);
    }
    Ok(song_hash(audio, lyrics))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn legacy(audio: &[u8], lyrics: &[u8]) -> Vec<u8> {
        let json = serde_json::json!([{
            "title": "Song", "artist": "Artist", "audioSize": audio.len(),
            "lyricsSize": lyrics.len(), "coverSize": 0
        }])
        .to_string();
        [
            LEGACY,
            &(json.len() as u32).to_le_bytes(),
            json.as_bytes(),
            audio,
            lyrics,
        ]
        .concat()
    }

    #[test]
    fn bundle_round_trip_preserves_bytes_and_checks_both_formats() {
        let original = legacy(&[55; 9000], b"[00:00.00]lyrics");
        let archive = encode(&original).unwrap();
        assert_eq!(archive, encode(&original).unwrap());
        assert!(archive.len() < original.len());
        let decoded = decode(&archive).unwrap();
        let upgraded = decode(&original).unwrap();
        assert_eq!(decoded, upgraded);
        assert_eq!(parse(&original).unwrap().1, parse(&decoded).unwrap().1);
        let hash = identify(&original).unwrap();
        assert_eq!(
            parse(&decoded).unwrap().0[0].race_hash.as_ref(),
            Some(&hash)
        );
        assert_ne!(
            hash,
            identify(&legacy(&[55; 9000], b"[00:00.01]lyrics")).unwrap()
        );
        let mut corrupt = archive.clone();
        corrupt[9] ^= 1;
        assert!(decode(&corrupt).is_err());
        assert!(decode(&archive[..archive.len() - 3]).is_err());
        corrupt = archive;
        corrupt.push(0);
        assert!(decode(&corrupt).is_err());
    }
}
