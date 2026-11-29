#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod lrc;
mod youtube;

use rune::{Context, Source, Sources, Vm};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    borrow::Cow,
    cell::RefCell,
    error::Error,
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use unicode_normalization::UnicodeNormalization;
use wry::{WebContext, WebViewBuilder, http::Response};

#[cfg(target_os = "windows")]
use tao::{
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::Icon,
};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum GameAction {
    Parse {
        text: String,
        #[serde(default)]
        validate: bool,
    },
    Check {
        expected: String,
        typed: String,
    },
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum YoutubeAction {
    YoutubeSearch {
        query: String,
    },
    YoutubeDownload {
        video_id: String,
        language: String,
        session: Option<String>,
        browser: Option<youtube::Browser>,
    },
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Action {
    Game(GameAction),
    Youtube(YoutubeAction),
}

#[derive(Deserialize)]
struct Request {
    id: u64,
    #[serde(flatten)]
    action: Action,
}

fn rules() -> Result<Vm, Box<dyn Error>> {
    let context = Context::with_default_modules()?;
    let runtime = Arc::new(context.runtime()?);
    let mut sources = Sources::new();
    sources.insert(Source::new("practice", include_str!("practice.rn"))?)?;
    let unit = rune::prepare(&mut sources).with_context(&context).build()?;
    Ok(Vm::new(runtime, Arc::new(unit)))
}

fn accepts(vm: &mut Vm, expected: &str, typed: &str) -> Result<bool, Box<dyn Error>> {
    let expected: String = expected.nfc().collect();
    let typed: String = typed.nfc().collect();
    let result = vm.call(["accepts"], (expected.as_str(), typed.as_str()))?;
    Ok(rune::from_value(result)?)
}

fn respond(vm: &mut Vm, action: GameAction) -> Result<Value, Box<dyn Error>> {
    Ok(match action {
        GameAction::Parse { text, validate } => {
            if validate {
                json!(lrc::parse_editor(&text)?)
            } else {
                json!(lrc::parse(&text))
            }
        }
        GameAction::Check { expected, typed } => json!(accepts(vm, &expected, &typed)?),
    })
}

fn asset(path: &str) -> Response<Cow<'static, [u8]>> {
    let (bytes, content_type): (&[u8], &str) = match path {
        "/" => (
            include_bytes!("../ui/index.html"),
            "text/html; charset=utf-8",
        ),
        "/style.css" => (include_bytes!("../ui/style.css"), "text/css; charset=utf-8"),
        "/app.js" => (
            include_bytes!("../ui/app.js"),
            "text/javascript; charset=utf-8",
        ),
        "/lyric-editor.js" => (
            include_bytes!("../ui/lyric-editor.js"),
            "text/javascript; charset=utf-8",
        ),
        "/lyrics-lookup.js" => (
            include_bytes!("../ui/lyrics-lookup.js"),
            "text/javascript; charset=utf-8",
        ),
        "/bundles.js" => (
            include_bytes!("../ui/bundles.js"),
            "text/javascript; charset=utf-8",
        ),
        "/jsmediatags.min.js" => (
            include_bytes!("../ui/jsmediatags.min.js"),
            "text/javascript; charset=utf-8",
        ),
        "/LICENSE-jsmediatags.md" => (
            include_bytes!("../ui/LICENSE-jsmediatags.md"),
            "text/plain; charset=utf-8",
        ),
        "/tempo.js" => (
            include_bytes!("../ui/tempo.js"),
            "text/javascript; charset=utf-8",
        ),
        "/barlow-700.woff2" => (include_bytes!("../ui/barlow-700.woff2"), "font/woff2"),
        _ => {
            return Response::builder()
                .status(404)
                .body(Cow::Borrowed(&[][..]))
                .unwrap();
        }
    };
    Response::builder()
        .header("Content-Type", content_type)
        .body(Cow::Borrowed(bytes))
        .unwrap()
}

fn run() -> Result<(), Box<dyn Error>> {
    let rules = RefCell::new(rules()?);
    let event_loop = EventLoopBuilder::<Value>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let window_builder = WindowBuilder::new()
        .with_title("Molo Typer")
        .with_inner_size(LogicalSize::new(1160, 820))
        .with_min_inner_size(LogicalSize::new(380, 560));
    #[cfg(target_os = "windows")]
    let window_builder = {
        let icon = Icon::from_resource(1, None)?;
        window_builder
            .with_window_icon(Some(icon.clone()))
            .with_taskbar_icon(Some(icon))
    };
    let window = window_builder.build(&event_loop)?;

    let profile = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|directory| directory.join("Molo Typer").join("WebView2"));
    let mut web_context = WebContext::new(profile);
    let youtube_job = Arc::new(Mutex::new(()));
    let pending_audio = Arc::new(Mutex::new(None::<(u64, Vec<u8>)>));
    let protocol_audio = pending_audio.clone();
    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_custom_protocol("molo".into(), move |_, request| {
            let path = request.uri().path();
            if let Some(id) = path
                .strip_prefix("/youtube-audio/")
                .and_then(|id| id.parse::<u64>().ok())
            {
                if request.method() == wry::http::Method::GET
                    && let Ok(mut audio) = protocol_audio.lock()
                    && audio.as_ref().is_some_and(|(token, _)| *token == id)
                    && let Some((_, contents)) = audio.take()
                {
                    return Response::builder()
                        .header("Content-Type", "audio/mpeg")
                        .header("Cache-Control", "no-store")
                        .body(Cow::Owned(contents))
                        .unwrap();
                }
            }
            asset(path)
        })
        .with_url("molo://localhost/")
        .with_navigation_handler(|url| {
            matches!(
                url.as_str(),
                "molo://localhost/" | "http://molo.localhost/" | "https://molo.localhost/"
            )
        })
        .with_ipc_handler(move |message| {
            let Ok(request) = serde_json::from_str::<Request>(message.body()) else {
                return;
            };
            let id = request.id;
            match request.action {
                Action::Game(action) => {
                    let result =
                        respond(&mut rules.borrow_mut(), action).map_err(|error| error.to_string());
                    let _ = proxy.send_event(ipc_response(id, result));
                }
                Action::Youtube(action) => {
                    let audio = pending_audio.clone();
                    let job = youtube_job.clone();
                    let proxy = proxy.clone();
                    thread::spawn(move || {
                        let result = (|| {
                            let _guard = job
                                .try_lock()
                                .map_err(|_| "A YouTube request is already running.")?;
                            match action {
                                YoutubeAction::YoutubeSearch { query } => {
                                    Ok(json!(youtube::search(&query)?))
                                }
                                YoutubeAction::YoutubeDownload {
                                    video_id,
                                    language,
                                    session,
                                    browser,
                                } => {
                                    let track = youtube::download(
                                        &video_id,
                                        &language,
                                        session.as_deref(),
                                        browser,
                                    )?;
                                    *audio.lock().map_err(
                                        |_| "The downloaded track couldn’t be opened.",
                                    )? = Some((id, track.audio));
                                    Ok(json!({
                                        "audioPath": format!("/youtube-audio/{id}"),
                                        "lyrics": track.lyrics,
                                        "captionWarning": track.caption_warning
                                    }))
                                }
                            }
                        })();
                        let response = match result {
                            Err(youtube::YoutubeError::SignInRequired) => json!({
                                "id": id, "code": "youtube_sign_in",
                                "error": "YouTube requires a signed-in session for this import."
                            }),
                            Err(youtube::YoutubeError::Message(error)) => {
                                ipc_response(id, Err(error))
                            }
                            Ok(result) => ipc_response(id, Ok(result)),
                        };
                        let _ = proxy.send_event(response);
                    });
                }
            }
        })
        .build(&window)?;

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            Event::UserEvent(response) => {
                let _ = webview.evaluate_script(&format!("window.receive({response})"));
            }
            _ => {}
        }
    });
}

fn ipc_response(id: u64, result: Result<Value, String>) -> Value {
    match result {
        Ok(result) => json!({ "id": id, "result": result }),
        Err(error) => json!({ "id": id, "error": error }),
    }
}

fn main() {
    if let Err(error) = run() {
        eprintln!("Molo Typer could not start: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rune_requires_the_whole_line_and_accepts_equivalent_unicode() {
        let mut vm = rules().unwrap();
        assert!(!accepts(&mut vm, "Keep the beat", "Keep the").unwrap());
        assert!(!accepts(&mut vm, "Keep the beat", "Keep the beet").unwrap());
        assert!(accepts(&mut vm, "Café", "Cafe\u{301}").unwrap());
    }
}
