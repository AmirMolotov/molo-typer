use serde::{Deserialize, Serialize};
use std::{
    cmp::Reverse,
    sync::Mutex,
    time::{Duration, Instant},
};

static LAST_SEARCH: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Deserialize)]
struct SearchResults {
    recordings: Vec<Recording>,
}

#[derive(Deserialize)]
struct Recording {
    title: String,
    score: u32,
    length: Option<u64>,
    #[serde(rename = "artist-credit", default)]
    credits: Vec<Credit>,
    #[serde(default)]
    releases: Vec<Release>,
}

#[derive(Deserialize)]
struct Credit {
    name: String,
    #[serde(default)]
    joinphrase: String,
}

#[derive(Deserialize)]
struct Release {
    id: String,
    title: String,
    status: Option<String>,
    #[serde(rename = "release-group")]
    group: Option<ReleaseGroup>,
}

#[derive(Deserialize)]
struct ReleaseGroup {
    id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongMatch {
    title: String,
    artist: String,
    release: String,
    length: Option<u64>,
    cover_group: Option<String>,
    cover_release: Option<String>,
}

fn quoted(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

pub fn search(title: &str, artist: &str, length: Option<u64>) -> Result<Vec<SongMatch>, String> {
    let title = title.trim();
    let artist = artist.trim();
    if title.is_empty() || title.chars().count() > 200 || artist.chars().count() > 200 {
        return Err(
            "Enter a song name and an optional artist of up to 200 characters each.".into(),
        );
    }
    {
        let mut last = LAST_SEARCH
            .lock()
            .map_err(|_| "MusicBrainz is unavailable.")?;
        if last.is_some_and(|time| time.elapsed() < Duration::from_secs(1)) {
            return Err("Wait a second before searching MusicBrainz again.".into());
        }
        *last = Some(Instant::now());
    }
    let mut query = format!("recording:{}", quoted(title));
    if !artist.is_empty() {
        query.push_str(&format!(" AND artist:{}", quoted(artist)));
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .user_agent(concat!(
            "MoloTyper/",
            env!("CARGO_PKG_VERSION"),
            " (https://github.com/AmirMolotov/molo-typer)"
        ))
        .https_only(true)
        .timeout_global(Some(Duration::from_secs(7)))
        .build()
        .into();
    let mut results: SearchResults = agent
        .get("https://musicbrainz.org/ws/2/recording/")
        .query("query", &query)
        .query("fmt", "json")
        .query("limit", "20")
        .call()
        .map_err(|error| match error {
            ureq::Error::StatusCode(429 | 503) => "MusicBrainz is busy. Try again in a moment.",
            _ => "Couldn’t reach MusicBrainz. Try again in a moment.",
        })?
        .body_mut()
        .with_config()
        .limit(2 * 1024 * 1024)
        .read_json()
        .map_err(|_| "MusicBrainz returned unreadable search results.")?;
    results.recordings.sort_by_key(|recording| {
        (
            Reverse(recording.score),
            recording
                .length
                .zip(length)
                .map_or(u64::MAX, |(actual, expected)| actual.abs_diff(expected)),
        )
    });
    let mut matches = Vec::<SongMatch>::new();
    for recording in results.recordings {
        let artist = recording
            .credits
            .into_iter()
            .map(|credit| credit.name + &credit.joinphrase)
            .collect::<String>();
        if recording.title.trim().is_empty() || artist.trim().is_empty() {
            continue;
        }
        let release = recording
            .releases
            .iter()
            .find(|release| release.status.as_deref() == Some("Official"))
            .or(recording.releases.first());
        let release_title = release.map_or("", |release| release.title.as_str());
        if matches.iter().any(|previous| {
            previous.title == recording.title
                && previous.artist == artist
                && previous.release == release_title
        }) {
            continue;
        }
        matches.push(SongMatch {
            title: recording.title,
            artist,
            release: release_title.to_owned(),
            length: recording.length,
            cover_group: release
                .and_then(|release| release.group.as_ref())
                .map(|group| group.id.clone()),
            cover_release: release.map(|release| release.id.clone()),
        });
        if matches.len() == 6 {
            break;
        }
    }
    Ok(matches)
}

#[cfg(test)]
mod tests {
    use super::quoted;

    #[test]
    fn quotes_titles_as_literal_catalog_terms() {
        assert_eq!(quoted(r#"Path \ "My Song""#), r#""Path \\ \"My Song\"""#);
    }
}
