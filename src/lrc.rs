use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Serialize, PartialEq)]
pub struct Chunk {
    start: f64,
    end: Option<f64>,
    lyric: String,
}

pub fn parse(input: &str) -> Vec<Chunk> {
    let mut timestamps = BTreeMap::<i64, Vec<&str>>::new();
    let mut offset = 0_i64;

    for line in input.trim_start_matches('\u{feff}').lines() {
        let mut line = line.trim();
        if let Some(value) = line
            .strip_prefix("[offset:")
            .and_then(|value| value.strip_suffix(']'))
        {
            offset = value.trim().parse().unwrap_or(offset);
            continue;
        }

        let mut starts = Vec::new();
        while let Some((tag, next)) = line.strip_prefix('[').and_then(|rest| rest.split_once(']')) {
            let Some(start) = timestamp(tag) else { break };
            starts.push(start);
            line = next;
        }

        let lyric = line.trim();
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
            start: start as f64 / 1000.0,
            end: timeline.peek().map(|(time, _)| *time as f64 / 1000.0),
            lyric: lyrics
                .iter()
                .flat_map(|lyric| lyric.split_whitespace())
                .collect::<Vec<_>>()
                .join(" "),
        });
    }
    chunks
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
                    lyric: "Same words Second voice".into()
                },
                Chunk {
                    start: 5.1,
                    end: None,
                    lyric: "Same words".into()
                },
            ]
        );
    }
}
