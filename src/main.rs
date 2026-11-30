#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod lrc;
mod song_catalog;

use rune::{Context, Source, Sources, Vm};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{borrow::Cow, cell::RefCell, error::Error, path::PathBuf, sync::Arc, thread};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use unicode_normalization::UnicodeNormalization;
use wry::{NewWindowResponse, WebContext, WebViewBuilder, http::Response};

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
            if validate {
                json!(lrc::parse_editor(&text)?)
            } else {
                json!(lrc::parse(&text))
            }
        }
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
        "/watch.js" => (
            include_bytes!("../ui/watch.js"),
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

fn watch_asset(path: &str) -> Response<Cow<'static, [u8]>> {
    let (bytes, content_type): (&[u8], &str) = match path {
        "/" => (
            include_bytes!("../ui/watch-player.html"),
            "text/html; charset=utf-8",
        ),
        "/player.js" => (
            include_bytes!("../ui/watch-player.js"),
            "text/javascript; charset=utf-8",
        ),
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

fn app_document(url: &str) -> bool {
    matches!(
        url,
        "molo://localhost/" | "http://molo.localhost/" | "https://molo.localhost/"
    )
}

#[cfg(target_os = "windows")]
fn open_in_browser(url: &str) {
    use windows::{
        Win32::{
            System::Com::{
                COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
            },
            UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        },
        core::{PCWSTR, w},
    };

    let url: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
    // The popup callback runs on a worker thread. Keep the URL alive for ShellExecuteW.
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(url.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
        if initialized.is_ok() {
            CoUninitialize();
        }
    }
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
    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_custom_protocol("molo".into(), |_, request| asset(request.uri().path()))
        .with_custom_protocol("molo-player".into(), |_, request| {
            watch_asset(request.uri().path())
        })
        .with_url("molo://localhost/")
        .with_navigation_handler(|url| app_document(&url))
        .with_new_window_req_handler(|url, _| {
            #[cfg(target_os = "windows")]
            if let Ok(uri) = url.parse::<wry::http::Uri>() {
                if uri.scheme_str() == Some("https")
                    && matches!(
                        uri.authority().map(|host| host.as_str()),
                        Some(
                            "www.youtube.com" | "youtube.com" | "youtu.be" | "accounts.google.com"
                        )
                    )
                {
                    open_in_browser(&url);
                }
            }
            NewWindowResponse::Deny
        })
        .with_ipc_handler(move |message| {
            if !app_document(&message.uri().to_string()) {
                return;
            }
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
                    let _ = proxy.send_event(ipc_response(request.id, result));
                });
                return;
            }
            let result =
                respond(&mut rules.borrow_mut(), request.action).map_err(|error| error.to_string());
            let _ = proxy.send_event(ipc_response(request.id, result));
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
    fn native_ipc_accepts_only_the_app_document() {
        assert!(app_document("http://molo.localhost/"));
        assert!(!app_document("http://molo-player.localhost/?v=M7lc1UVf-VE"));
        assert!(!app_document("https://www.youtube.com/embed/M7lc1UVf-VE"));
    }

    #[test]
    fn rune_requires_the_whole_line_and_accepts_equivalent_unicode() {
        let mut vm = rules().unwrap();
        assert!(!accepts(&mut vm, "Keep the beat", "Keep the").unwrap());
        assert!(!accepts(&mut vm, "Keep the beat", "Keep the beet").unwrap());
        assert!(accepts(&mut vm, "Café", "Cafe\u{301}").unwrap());
    }
}
