use serde_json::Value;
use std::{sync::OnceLock, time::Duration};

const SERVER: &str = "https://scheduler.momentummania.com/molo-typer/v1/room";
// The room version tracks gameplay compatibility across desktop releases.
const RACE_RULESET: &str = "0.1.19";
const UNAVAILABLE: &str = "Couldn’t reach multiplayer. Check your connection and try again.";

pub fn relay(input: &[u8]) -> Result<(u16, Vec<u8>), &'static str> {
    if input.len() > 4096 {
        return Err("The multiplayer request is too large.");
    }
    let mut command: Value =
        serde_json::from_slice(input).map_err(|_| "Invalid multiplayer request.")?;
    match command["command"].as_str() {
        Some("host") if command["track"].is_object() => {
            command["track"]["version"] = RACE_RULESET.into()
        }
        Some("join") => command["version"] = RACE_RULESET.into(),
        _ => {}
    }
    static CLIENT: OnceLock<(ureq::Agent, String)> = OnceLock::new();
    let (agent, endpoint) = CLIENT.get_or_init(|| {
        let local = std::env::var("MOLO_TYPER_LOCAL_RACE_PORT")
            .ok()
            .and_then(|port| port.parse::<u16>().ok());
        let agent = ureq::Agent::config_builder()
            .https_only(local.is_none())
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(5)))
            .build()
            .into();
        let endpoint = local.map_or_else(
            || SERVER.into(),
            |port| format!("http://127.0.0.1:{port}/molo-typer/v1/room"),
        );
        (agent, endpoint)
    });
    let mut response = agent
        .post(endpoint)
        .send_json(command)
        .map_err(|_| UNAVAILABLE)?;
    let status = response.status().as_u16();
    let body = response.body_mut().with_config().limit(1024 * 1024);
    if status >= 500 {
        return Err(UNAVAILABLE);
    }
    let bytes = body.read_to_vec().map_err(|_| UNAVAILABLE)?;
    Ok((status, bytes))
}
