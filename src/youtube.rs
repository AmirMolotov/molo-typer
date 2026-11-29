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

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Browser {
    Firefox,
    Chrome,
    Edge,
}

impl Browser {
    fn argument(self) -> &'static str {
        match self {
            Self::Firefox => "firefox",
            Self::Chrome => "chrome",
            Self::Edge => "edge",
        }
    }
}

#[derive(Debug)]
pub enum YoutubeError {
    SignInRequired,
    Message(String),
}

impl From<String> for YoutubeError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

impl From<&str> for YoutubeError {
    fn from(message: &str) -> Self {
        Self::Message(message.to_owned())
    }
}

fn youtube_session(text: &str) -> Result<String, YoutubeError> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if text.len() > 512 * 1024
        || !matches!(
            lines.next(),
            Some("# Netscape HTTP Cookie File" | "# HTTP Cookie File")
        )
    {
        return Err("Choose a YouTube cookies.txt file in Netscape format, up to 512 KB.".into());
    }

    let newline = if cfg!(windows) { "\r\n" } else { "\n" };
    let mut contents = format!("# Netscape HTTP Cookie File{newline}");
    let header_length = contents.len();
    for line in lines {
        let fields = line.split('\t').collect::<Vec<_>>();
        if fields.len() != 7 {
            continue;
        }
        let domain = fields[0]
            .trim_start_matches("#HttpOnly_")
            .trim_start_matches('.')
            .to_ascii_lowercase();
        if domain == "youtube.com" || domain.ends_with(".youtube.com") {
            contents.push_str(line);
            contents.push_str(newline);
        }
    }
    if contents.len() == header_length {
        return Err("This file has no youtube.com cookies. Export a signed-in YouTube session and try again.".into());
    }
    Ok(contents)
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

fn run(
    directory: &Path,
    args: &[&str],
    seconds: u64,
    has_session: bool,
    browser: Option<Browser>,
) -> Result<String, YoutubeError> {
    let stdout = directory.join("stdout.log");
    let stderr = directory.join("stderr.log");
    let spawn = |mut command: Command| {
        #[cfg(windows)]
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        if let Some(browser) = browser {
            command.args(["--cookies-from-browser", browser.argument()]);
        } else if has_session {
            command.args(["--cookies", "session.txt"]);
        }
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
    .map_err(|error| -> YoutubeError {
        match error.kind() {
            io::ErrorKind::NotFound => {
                "Install yt-dlp and add it to PATH to use YouTube import.".into()
            }
            _ => format!("Couldn’t start yt-dlp. {error}").into(),
        }
    })?;
    let deadline = Instant::now() + Duration::from_secs(seconds);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                return Ok(fs::read_to_string(stdout).map_err(|error| error.to_string())?);
            }
            Ok(Some(_)) => {
                let output = fs::read_to_string(stderr).unwrap_or_default();
                let message = output
                    .lines()
                    .rev()
                    .find(|line| line.starts_with("ERROR: "));
                if message.is_some_and(|line| line.contains("Sign in to confirm")) {
                    return Err(YoutubeError::SignInRequired);
                }
                if browser.is_some() {
                    return Err("Couldn’t use this browser’s YouTube session. Sign in to YouTube in Firefox and select Firefox, or choose a cookies.txt file.".into());
                }
                if has_session {
                    return Err("yt-dlp couldn’t import this video with the selected session. Try another result or select a fresh session file.".into());
                }
                return Err(message
                    .map(|line| {
                        line.trim_start_matches("ERROR: ")
                            .chars()
                            .take(360)
                            .collect()
                    })
                    .unwrap_or_else(|| {
                        "yt-dlp couldn’t complete the request. Try again.".to_string()
                    })
                    .into());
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

pub fn search(query: &str) -> Result<Vec<Video>, YoutubeError> {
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
        false,
        None,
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

pub fn download(
    id: &str,
    language: &str,
    session: Option<&str>,
    browser: Option<Browser>,
) -> Result<Download, YoutubeError> {
    if !valid_id(id) || (!language.is_empty() && !valid_language(language)) {
        return Err(
            "Choose a YouTube result and enter a caption language code such as en or fa.".into(),
        );
    }
    let directory = tempfile::tempdir().map_err(|error| error.to_string())?;
    let session = session.filter(|_| browser.is_none());
    if let Some(session) = session {
        fs::write(
            directory.path().join("session.txt"),
            youtube_session(session)?,
        )
        .map_err(|_| "Couldn’t open the selected YouTube session for this import.")?;
    }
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
            "bestaudio/best",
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
        session.is_some(),
        browser,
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
            session.is_some(),
            browser,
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
    fn session_keeps_youtube_cookies_and_discards_other_sites() {
        let sample = concat!(
            "# Netscape HTTP Cookie File\r\n",
            "#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t123\tSIGNED_IN\tfixture\r\n",
            ".example.org\tTRUE\t/\tTRUE\t123\tOTHER\tfixture\r\n",
            "notyoutube.com\tFALSE\t/\tTRUE\t123\tOTHER\tfixture\r\n",
        );
        let filtered = youtube_session(sample).unwrap();
        assert!(filtered.contains("#HttpOnly_.youtube.com"));
        assert!(!filtered.contains("OTHER"));
        assert!(youtube_session("# Netscape HTTP Cookie File\n").is_err());
        assert!(youtube_session("{}").is_err());
    }

    #[test]
    fn youtube_arguments_accept_only_video_ids_and_language_codes() {
        assert!(valid_id("Abc_123-xyz"));
        assert!(!valid_id("../clip.mp3"));
        assert!(valid_language("en-US"));
        assert!(!valid_language("en.*,all"));
        assert!(!valid_language("../en"));
    }
}
