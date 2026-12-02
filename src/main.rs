#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod bundle;
mod lrc;
mod lyricsfile;
mod race;
mod song_catalog;

use rune::{Context, Source, Sources, Vm};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{borrow::Cow, cell::RefCell, error::Error, path::PathBuf, sync::Arc, thread};
use tao::{
    dpi::{LogicalSize, PhysicalSize},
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
enum Action {
    Parse {
        text: String,
        #[serde(default)]
        validate: bool,
    },
    ReadLyricsfile {
        text: String,
    },
    CompactPlayer {
        enabled: bool,
    },
    Check {
        expected: String,
        typed: String,
    },
    FindSong {
        title: String,
        artist: String,
        length: Option<u64>,
    },
}

enum AppEvent {
    Reply(Value),
    CompactPlayer { id: u64, enabled: bool },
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

fn respond(vm: &mut Vm, action: Action) -> Result<Value, Box<dyn Error>> {
    Ok(match action {
        Action::Parse { text, validate } => {
            if lyricsfile::looks_like_yaml(&text) {
                json!(lyricsfile::parse(&text)?.cues)
            } else if validate {
                json!(lrc::parse_editor(&text)?)
            } else {
                json!(lrc::parse(&text))
            }
        }
        Action::ReadLyricsfile { text } => json!(lyricsfile::parse(&text)?),
        Action::CompactPlayer { .. } => unreachable!("window actions run on the event loop"),
        Action::Check { expected, typed } => json!(accepts(vm, &expected, &typed)?),
        Action::FindSong { .. } => unreachable!("catalog requests run on a worker thread"),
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
        "/memory.js" => (
            include_bytes!("../ui/memory.js"),
            "text/javascript; charset=utf-8",
        ),
        "/history.js" => (
            include_bytes!("../ui/history.js"),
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
        "/song-details.js" => (
            include_bytes!("../ui/song-details.js"),
            "text/javascript; charset=utf-8",
        ),
        "/multiplayer.js" => (
            include_bytes!("../ui/multiplayer.js"),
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

fn local_api(path: &str, body: &[u8]) -> Response<Cow<'static, [u8]>> {
    let (status, data) = match path {
        "/api/bundle/encode" => bundle::encode(body).map(|data| (200, data)),
        "/api/bundle/decode" => bundle::decode(body).map(|data| (200, data)),
        "/api/bundle/song-hash" => bundle::identify(body).map(|hash| (200, hash.into_bytes())),
        "/api/race" => race::relay(body),
        _ => Err("Invalid app request."),
    }
    .unwrap_or_else(|error| {
        let status = if path == "/api/race" { 503 } else { 400 };
        (status, error.as_bytes().to_vec())
    });
    Response::builder()
        .status(status)
        .header("Content-Type", "application/octet-stream")
        .header("Cache-Control", "no-store")
        .body(Cow::Owned(data))
        .unwrap()
}

fn run() -> Result<(), Box<dyn Error>> {
    let rules = RefCell::new(rules()?);
    let event_loop = EventLoopBuilder::<AppEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let minimum_size = LogicalSize::new(380, 560);
    let window_builder = WindowBuilder::new()
        .with_title("Molo Typer")
        .with_inner_size(LogicalSize::new(1160, 820))
        .with_min_inner_size(minimum_size);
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
    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_asynchronous_custom_protocol("molo".into(), |_, request, responder| {
            let path = request.uri().path();
            if request.method() == "POST" && path.starts_with("/api/") {
                thread::spawn(move || {
                    responder.respond(local_api(request.uri().path(), request.body()));
                });
            } else {
                responder.respond(asset(path));
            }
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
            if let Action::FindSong {
                title,
                artist,
                length,
            } = request.action
            {
                let proxy = proxy.clone();
                thread::spawn(move || {
                    let result =
                        song_catalog::search(&title, &artist, length).map(|matches| json!(matches));
                    let _ = proxy.send_event(AppEvent::Reply(ipc_response(request.id, result)));
                });
                return;
            }
            if let Action::CompactPlayer { enabled } = request.action {
                let _ = proxy.send_event(AppEvent::CompactPlayer {
                    id: request.id,
                    enabled,
                });
                return;
            }
            let result =
                respond(&mut rules.borrow_mut(), request.action).map_err(|error| error.to_string());
            let _ = proxy.send_event(AppEvent::Reply(ipc_response(request.id, result)));
        })
        .build(&window)?;

    let mut full_window: Option<(PhysicalSize<u32>, bool)> = None;
    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            Event::UserEvent(AppEvent::Reply(response)) => {
                let _ = webview.evaluate_script(&format!("window.receive({response})"));
            }
            Event::UserEvent(AppEvent::CompactPlayer { id, enabled }) => {
                if enabled && full_window.is_none() {
                    full_window = Some((window.inner_size(), window.is_maximized()));
                    window.set_maximized(false);
                    window.set_min_inner_size(Some(LogicalSize::new(320, 220)));
                    window.set_inner_size(LogicalSize::new(390, 250));
                } else if !enabled && let Some((size, maximized)) = full_window.take() {
                    window.set_min_inner_size(Some(minimum_size));
                    if maximized {
                        window.set_maximized(true);
                    } else {
                        window.set_inner_size(size);
                    }
                }
                let response = ipc_response(id, Ok(json!(enabled)));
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
