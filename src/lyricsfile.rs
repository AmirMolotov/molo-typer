use crate::lrc::{Chunk, TimedWord};
use serde::Deserialize;

#[derive(Deserialize)]
struct Lyricsfile {
    version: String,
    metadata: Metadata,
    plain: Option<String>,
    #[serde(default)]
    lines: Vec<Line>,
}

#[derive(Deserialize)]
struct Metadata {
    language: Option<String>,
}

#[derive(Deserialize)]
struct Line {
    text: String,
    start_ms: u64,
    end_ms: Option<u64>,
    #[serde(default)]
    words: Vec<Word>,
}

#[derive(Deserialize)]
struct Word {
    text: String,
    start_ms: u64,
    end_ms: Option<u64>,
}

#[derive(serde::Serialize)]
pub struct Parsed {
    pub cues: Vec<Chunk>,
    pub plain: Option<String>,
    pub language: Option<String>,
}

pub fn looks_like_yaml(text: &str) -> bool {
    let text = text.trim_start_matches('\u{feff}').trim_start();
    text.starts_with('{')
        || text.lines().any(|line| {
            line.split_once(':')
                .is_some_and(|(key, _)| matches!(key.trim_end(), "version" | "metadata"))
        })
}

pub fn parse(text: &str) -> Result<Parsed, String> {
    if text.len() > 2 * 1024 * 1024 {
        return Err("Choose a Lyricsfile smaller than 2 MiB.".into());
    }
    let mut file: Lyricsfile = serde_yaml_ng::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|error| format!("Couldn’t read Lyricsfile YAML: {error}"))?;
    if file.version != "1.0" {
        return Err(format!(
            "Lyricsfile version {} is unsupported. Use version 1.0.",
            file.version
        ));
    }

    file.lines.sort_by_key(|line| line.start_ms);
    let mut lines = file.lines.into_iter().peekable();
    let mut cues = Vec::new();
    let seconds = |ms| ms as f64 / 1000.0;
    while let Some(line) = lines.next() {
        let label = cues.len() + 1;
        if line.end_ms.is_some_and(|end| end < line.start_ms)
            || line
                .words
                .iter()
                .any(|word| word.end_ms.is_some_and(|end| end < word.start_ms))
        {
            return Err(format!(
                "A timestamp on lyric line {label} ends before it starts."
            ));
        }
        let last_word_end = line
            .words
            .iter()
            .map(|word| word.end_ms.unwrap_or(word.start_ms))
            .max();
        let end = line.end_ms.or_else(|| {
            lines
                .peek()
                .filter(|next| next.start_ms > line.start_ms)
                .map(|next| next.start_ms.max(last_word_end.unwrap_or(0)))
        });
        let mut words = line.words.into_iter().peekable();
        let mut timed_words = Vec::new();
        while let Some(word) = words.next() {
            timed_words.push(TimedWord {
                start: seconds(word.start_ms),
                end: word
                    .end_ms
                    .or_else(|| {
                        words
                            .peek()
                            .filter(|next| next.start_ms > word.start_ms)
                            .map(|next| next.start_ms)
                    })
                    .or(end)
                    .map(seconds),
                text: word.text,
            });
        }
        if !line.text.trim().is_empty() {
            cues.push(Chunk {
                start: seconds(line.start_ms),
                end: end.map(seconds),
                lyric: line.text,
                words: timed_words,
            });
        }
    }
    Ok(Parsed {
        cues,
        plain: file.plain,
        language: file.metadata.language,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_word_spacing_and_uses_explicit_and_inferred_ends() {
        let parsed = parse(
            r#"
version: '1.0'
metadata: { title: Demo, artist: Singer, language: en }
lines:
  - text: 'Hello world'
    start_ms: 1000
    end_ms: 2600
    words:
      - { text: 'Hello ', start_ms: 1100, end_ms: 1500 }
      - { text: world, start_ms: 1700 }
  - { text: Again, start_ms: 2000 }
"#,
        )
        .unwrap();
        assert_eq!(parsed.language.as_deref(), Some("en"));
        assert_eq!(parsed.cues[0].end, Some(2.6));
        assert_eq!(parsed.cues[0].words[0].text, "Hello ");
        assert_eq!(parsed.cues[0].words[0].end, Some(1.5));
        assert_eq!(parsed.cues[0].words[1].end, Some(2.6));
    }

    #[test]
    fn rejects_unsupported_versions_and_reversed_cues() {
        assert!(parse("version: '2.0'\nmetadata: {}").is_err());
        assert!(
            parse("version: '1.0'\nmetadata: {}\nlines: [{text: hi, start_ms: 2, end_ms: 1}]")
                .is_err()
        );
    }
}
