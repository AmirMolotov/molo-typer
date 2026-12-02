use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Serialize, PartialEq)]
pub struct Chunk {
    pub start: f64,
    pub end: Option<f64>,
    pub lyric: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<TimedWord>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct TimedWord {
    pub start: f64,
    pub end: Option<f64>,
    pub text: String,
}

pub fn parse(input: &str) -> Vec<Chunk> {
    parse_lines(input, false).unwrap_or_default()
}

pub fn parse_editor(input: &str) -> Result<Vec<Chunk>, String> {
    parse_lines(input, true)
}

fn parse_lines(input: &str, validate: bool) -> Result<Vec<Chunk>, String> {
    let mut timestamps = BTreeMap::<i64, Vec<&str>>::new();
    let mut offset = 0_i64;

    for (index, line) in input.trim_start_matches('\u{feff}').lines().enumerate() {
        let mut line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(value) = line
            .strip_prefix("[offset:")
            .and_then(|value| value.strip_suffix(']'))
        {
            match value.trim().parse() {
                Ok(value) => offset = value,
                Err(_) if validate => {
                    return Err(format!(
                        "Line {} needs an offset in whole milliseconds.",
                        index + 1
                    ));
                }
                Err(_) => (),
            }
            continue;
        }

        let mut starts = Vec::new();
        while let Some((tag, next)) = line.strip_prefix('[').and_then(|rest| rest.split_once(']')) {
            let Some(start) = timestamp(tag) else { break };
            starts.push(start);
            line = next;
        }

        let lyric = line.trim();
        if validate && starts.is_empty() && !metadata(lyric) {
            return Err(format!(
                "Line {} needs a timestamp such as [00:12.50].",
                index + 1
            ));
        }
        for start in starts {
            let lines = timestamps.entry(start).or_default();
            if !lyric.is_empty() && !lines.contains(&lyric) {
                lines.push(lyric);
            }
        }
    }

    let mut adjusted = BTreeMap::<i64, Vec<&str>>::new();
    for (timestamp, lyrics) in timestamps {
        let start = timestamp.saturating_add(offset).max(0);
        adjusted.entry(start).or_default().extend(lyrics);
    }

    let mut timeline = adjusted.into_iter().peekable();
    let mut chunks = Vec::new();
    while let Some((start, lyrics)) = timeline.next() {
        if lyrics.is_empty() {
            continue;
        }
        chunks.push(Chunk {
            words: Vec::new(),
            start: start as f64 / 1000.0,
            end: timeline.peek().map(|(time, _)| *time as f64 / 1000.0),
            lyric: lyrics
                .iter()
                .flat_map(|lyric| lyric.split_whitespace())
                .collect::<Vec<_>>()
                .join(" "),
        });
    }
    Ok(chunks)
}

fn metadata(line: &str) -> bool {
    line.strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .and_then(|tag| tag.split_once(':'))
        .is_some_and(|(key, value)| {
            !key.is_empty()
                && key.bytes().all(|byte| byte.is_ascii_alphabetic())
                && !value.contains(']')
        })
}

fn timestamp(tag: &str) -> Option<i64> {
    let (minutes, seconds) = tag.split_once(':')?;
    let (seconds, fraction) = seconds.split_once('.').unwrap_or((seconds, ""));
    if minutes.is_empty()
        || seconds.is_empty()
        || !minutes
            .bytes()
            .chain(seconds.bytes())
            .chain(fraction.bytes())
            .all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    let minutes = minutes.parse::<i64>().ok()?;
    let seconds = seconds.parse::<i64>().ok()?;
    if seconds >= 60 {
        return None;
    }
    let mut milliseconds = 0;
    for digit in fraction
        .bytes()
        .take(3)
        .chain(std::iter::repeat(b'0'))
        .take(3)
    {
        milliseconds = milliseconds * 10 + i64::from(digit - b'0');
    }
    minutes
        .checked_mul(60_000)?
        .checked_add(seconds * 1000 + milliseconds)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editor_accepts_metadata_and_instrumental_cues_and_reports_untimed_lines() {
        let lrc = "[ar:Demo]\n[offset:-100]\n[00:01.000]Café\n[00:02.000]";
        assert_eq!(parse_editor(lrc).unwrap(), parse(lrc));
        assert!(
            parse_editor("[ar:Demo]\n[00:01]First line\nUntimed line")
                .unwrap_err()
                .contains("3")
        );
        assert!(parse_editor("[00:65]Bad time").is_err());
        assert!(parse_editor("[offset:later]\n[00:01]First line").is_err());
    }

    #[test]
    fn sorts_repeated_timestamps_and_ends_at_instrumental_cue() {
        let chunks = parse(
            "\u{feff}[ar:Demo]\n[00:05.2][00:01.15]Same    words\n[00:02]\n[00:01.150]Second\t\u{a0}voice\n[offset:-100]",
        );
        assert_eq!(
            chunks,
            [
                Chunk {
                    start: 1.05,
                    end: Some(1.9),
                    lyric: "Same words Second voice".into(),
                    words: Vec::new(),
                },
                Chunk {
                    start: 5.1,
                    end: None,
                    lyric: "Same words".into(),
                    words: Vec::new(),
                },
            ]
        );
    }
}
