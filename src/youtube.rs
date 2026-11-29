use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{self, Read},
    path::Path,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Deserialize, Serialize)]
pub struct Video {
    #[serde(default)]
    id: String,
    #[serde(default)]
    title: String,
    channel: Option<String>,
    #[serde(skip_serializing)]
    uploader: Option<String>,
    duration: Option<f64>,
}

#[derive(Deserialize)]
struct Search {
    entries: Vec<Option<Video>>,
}

pub struct Download {
    pub audio: Vec<u8>,
    pub lyrics: Option<String>,
    pub caption_warning: bool,
}

fn valid_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

fn valid_language(language: &str) -> bool {
    language
        .as_bytes()
        .first()
        .is_some_and(u8::is_ascii_alphabetic)
        && language.len() <= 20
        && language
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

fn run(directory: &Path, args: &[&str], seconds: u64) -> Result<String, String> {
    let stdout = directory.join("stdout.log");
    let stderr = directory.join("stderr.log");
    let spawn = |mut command: Command| {
        #[cfg(windows)]
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        command
            .args([
                "--ignore-config",
                "--no-plugin-dirs",
                "--no-progress",
                "--encoding",
                "utf-8",
                "--js-runtimes",
                "node",
                "--socket-timeout",
                "10",
                "--retries",
                "1",
                "--extractor-retries",
                "1",
                "--fragment-retries",
                "1",
            ])
            .args(args)
            .current_dir(directory)
            .stdin(Stdio::null())
            .stdout(File::create(&stdout)?)
            .stderr(File::create(&stderr)?)
            .spawn()
    };
    let mut child = spawn(Command::new(if cfg!(windows) {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    }))
    .or_else(|error| {
        if cfg!(windows) && error.kind() == io::ErrorKind::NotFound {
            // The platform-independent yt-dlp download is a Python zip application.
            let path = std::env::var_os("PATH").unwrap_or_default();
            if let Some(zipapp) = std::env::split_paths(&path)
                .filter(|path| path.is_absolute())
                .map(|path| path.join("yt-dlp"))
                .find(|path| path.is_file())
            {
                let mut python = Command::new("python.exe");
                python.arg("-I").arg(zipapp);
                return spawn(python);
            }
        }
        Err(error)
    })
    .map_err(|error| match error.kind() {
        io::ErrorKind::NotFound => {
            "Install yt-dlp and add it to PATH to use YouTube import.".into()
        }
        _ => format!("Couldn’t start yt-dlp. {error}"),
    })?;
    let deadline = Instant::now() + Duration::from_secs(seconds);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                return fs::read_to_string(stdout).map_err(|error| error.to_string());
            }
            Ok(Some(_)) => {
                let output = fs::read_to_string(stderr).unwrap_or_default();
                let message = output
                    .lines()
                    .rev()
                    .find(|line| line.starts_with("ERROR: "));
                if message.is_some_and(|line| line.contains("Sign in to confirm")) {
                    return Err("YouTube requires sign-in for this download. Try another result or choose a local MP3.".into());
                }
                return Err(message
                    .map(|line| {
                        line.trim_start_matches("ERROR: ")
                            .chars()
                            .take(360)
                            .collect()
                    })
                    .unwrap_or_else(|| "yt-dlp couldn’t complete the request. Try again.".into()));
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(100)),
            Ok(None) | Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("YouTube took too long to respond. Try again.".into());
            }
        }
    }
}

pub fn search(query: &str) -> Result<Vec<Video>, String> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 160 {
        return Err("Enter a song name of up to 160 characters.".into());
    }
    let directory = tempfile::tempdir().map_err(|error| error.to_string())?;
    let query = format!("ytsearch6:{query}");
    let output = run(
        directory.path(),
        &["--flat-playlist", "--dump-single-json", "--", &query],
        30,
    )?;
    let results: Search = serde_json::from_str(&output)
        .map_err(|_| "yt-dlp returned unreadable search results.".to_string())?;
    Ok(results
        .entries
        .into_iter()
        .flatten()
        .filter(|video| valid_id(&video.id) && !video.title.trim().is_empty())
        .map(|mut video| {
            video.channel = video.channel.or(video.uploader.take());
            video
        })
        .take(6)
        .collect())
}

pub fn download(id: &str, language: &str) -> Result<Download, String> {
    if !valid_id(id) || (!language.is_empty() && !valid_language(language)) {
        return Err(
            "Choose a YouTube result and enter a caption language code such as en or fa.".into(),
        );
    }
    let directory = tempfile::tempdir().map_err(|error| error.to_string())?;
    let url = format!("https://www.youtube.com/watch?v={id}");
    run(
        directory.path(),
        &[
            "--no-playlist",
            "--match-filters",
            "!is_live & duration <= 1200",
            "--max-filesize",
            "40M",
            "-f",
            "bestaudio",
            "--extract-audio",
            "--audio-format",
            "mp3",
            "--audio-quality",
            "128K",
            "--output",
            "track.%(ext)s",
            "--",
            &url,
        ],
        120,
    )?;
    let file = File::open(directory.path().join("track.mp3"))
        .map_err(|_| "Choose a video under 20 minutes with downloadable audio.".to_string())?;
    let mut audio = Vec::new();
    file.take(40 * 1024 * 1024 + 1)
        .read_to_end(&mut audio)
        .map_err(|error| error.to_string())?;
    if audio.is_empty() || audio.len() > 40 * 1024 * 1024 {
        return Err("The downloaded audio is empty or larger than 40 MB.".into());
    }

    let mut lyrics = None;
    let mut caption_warning = false;
    if !language.is_empty() {
        caption_warning = run(
            directory.path(),
            &[
                "--no-playlist",
                "--skip-download",
                "--write-subs",
                "--write-auto-subs",
                "--sub-langs",
                language,
                "--sub-format",
                "vtt/best",
                "--convert-subs",
                "lrc",
                "--output",
                "track.%(ext)s",
                "--",
                &url,
            ],
            35,
        )
        .is_err();
        let path = directory.path().join(format!("track.{language}.lrc"));
        if let Ok(file) = File::open(path) {
            let mut text = String::new();
            if file.take(512 * 1024 + 1).read_to_string(&mut text).is_ok()
                && text.len() <= 512 * 1024
                && !crate::lrc::parse(&text).is_empty()
            {
                lyrics = Some(text);
            }
        }
    }
    Ok(Download {
        audio,
        lyrics,
        caption_warning,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn youtube_arguments_accept_only_video_ids_and_language_codes() {
        assert!(valid_id("Abc_123-xyz"));
        assert!(!valid_id("../clip.mp3"));
        assert!(valid_language("en-US"));
        assert!(!valid_language("en.*,all"));
        assert!(!valid_language("../en"));
    }
}
