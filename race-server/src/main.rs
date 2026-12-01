use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fmt::Write,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const API: &str = "/molo-typer/v1";
const COUNTDOWN: Duration = Duration::from_secs(4);
const IDLE_TIMEOUT: Duration = Duration::from_secs(30);
const ROOM_LIFETIME: Duration = Duration::from_secs(90 * 60);
const MAX_ROOMS: usize = 256;
const MAX_PLAYERS: usize = 8;
const MAX_CLIPS: u32 = 4096;
const MAX_POINTS_PER_CLIP: u32 = 200;
const MAX_FINISH_REPORT_DELAY_MS: u64 = 2_000;

type Rooms = Arc<Mutex<HashMap<String, Room>>>;
type ApiError = (StatusCode, &'static str);
const BAD_REQUEST: ApiError = (
    StatusCode::BAD_REQUEST,
    "Check the room information and try again.",
);
const MISSING: ApiError = (
    StatusCode::NOT_FOUND,
    "This room has closed or the code is incorrect.",
);
const NOT_PLAYER: ApiError = (
    StatusCode::UNAUTHORIZED,
    "Your connection to this room expired.",
);
const FULL: ApiError = (StatusCode::CONFLICT, "This room is full.");
const STARTED: ApiError = (StatusCode::CONFLICT, "This race has already started.");

#[derive(Clone, Deserialize, Serialize)]
struct Track {
    hash: String,
    title: String,
    artist: String,
    difficulty: Difficulty,
    clips: u32,
    version: String,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Difficulty {
    Easy,
    Normal,
    Hard,
}

#[derive(Clone, Copy, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Ranking {
    #[default]
    Points,
    Time,
}

#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "snake_case")]
enum Command {
    Host {
        name: String,
        track: Track,
        #[serde(default)]
        bundled: bool,
        #[serde(default)]
        public: bool,
        #[serde(default)]
        ranking: Ranking,
    },
    ListPublic,
    Inspect {
        code: String,
    },
    Join {
        code: String,
        name: String,
        hash: String,
        clips: u32,
        version: String,
        #[serde(default)]
        ranking: Ranking,
    },
    Start {
        code: String,
        token: String,
    },
    Update {
        code: String,
        token: String,
        completed: u32,
        position: u16,
        score: u32,
        finished_ms: Option<u64>,
    },
    Leave {
        code: String,
        token: String,
    },
}

#[derive(Clone, Serialize)]
struct Player {
    id: u32,
    name: String,
    completed: u32,
    position: u16,
    score: u32,
    finished_ms: Option<u64>,
    connected: bool,
}

struct Member {
    player: Player,
    seen: Instant,
}

struct Room {
    track: Track,
    public: bool,
    ranking: Ranking,
    created: Instant,
    start_at: Option<Instant>,
    host: String,
    members: HashMap<String, Member>,
    next_id: u32,
}

#[derive(Serialize)]
struct Snapshot {
    code: String,
    public: bool,
    ranking: Ranking,
    track: Track,
    players: Vec<Player>,
    host_id: u32,
    starts_in_ms: Option<i64>,
}

#[derive(Serialize)]
struct PublicRoom {
    code: String,
    ranking: Ranking,
    title: String,
    artist: String,
    difficulty: Difficulty,
    host: String,
    player_count: usize,
    capacity: usize,
}

#[derive(Serialize)]
struct Reply {
    #[serde(skip_serializing_if = "Option::is_none")]
    token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    player_id: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    room: Option<Snapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    public_rooms: Option<Vec<PublicRoom>>,
}

fn millis(duration: Duration) -> u64 {
    duration.as_millis() as u64
}

impl Room {
    fn add(&mut self, name: String, now: Instant) -> Result<(String, u32), ApiError> {
        if self.members.len() >= MAX_PLAYERS {
            return Err(FULL);
        }
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 24 || name.chars().any(char::is_control) {
            return Err((
                StatusCode::BAD_REQUEST,
                "Set a username of up to 24 characters in Settings.",
            ));
        }
        if self
            .members
            .values()
            .any(|member| member.player.name.to_lowercase() == name.to_lowercase())
        {
            return Err((
                StatusCode::CONFLICT,
                "This username is already in the room. Choose another in Settings.",
            ));
        }
        let mut bytes = [0; 16];
        random(&mut bytes)?;
        let token = bytes
            .iter()
            .fold(String::with_capacity(32), |mut token, byte| {
                write!(&mut token, "{byte:02x}").expect("writing to a String is infallible");
                token
            });
        let id = self.next_id;
        self.next_id += 1;
        self.members.insert(
            token.clone(),
            Member {
                player: Player {
                    id,
                    name: name.into(),
                    completed: 0,
                    position: 0,
                    score: 0,
                    finished_ms: None,
                    connected: true,
                },
                seen: now,
            },
        );
        Ok((token, id))
    }

    fn snapshot(&self, code: String, now: Instant) -> Snapshot {
        let mut players: Vec<_> = self
            .members
            .values()
            .map(|member| member.player.clone())
            .collect();
        players.sort_by(|first, second| {
            let withdrew = |player: &Player| !player.connected && player.finished_ms.is_none();
            let finish = |player: &Player| player.finished_ms.unwrap_or(u64::MAX);
            let progress = || {
                second
                    .completed
                    .cmp(&first.completed)
                    .then_with(|| second.position.cmp(&first.position))
            };
            let score = || second.score.cmp(&first.score);
            withdrew(first)
                .cmp(&withdrew(second))
                .then_with(|| match self.ranking {
                    Ranking::Points => score()
                        .then_with(progress)
                        .then_with(|| finish(first).cmp(&finish(second))),
                    Ranking::Time => finish(first)
                        .cmp(&finish(second))
                        .then_with(progress)
                        .then_with(score),
                })
                .then_with(|| first.id.cmp(&second.id))
        });
        Snapshot {
            code,
            public: self.public,
            ranking: self.ranking,
            track: self.track.clone(),
            players,
            host_id: 1,
            starts_in_ms: self.start_at.map(|start| {
                if start > now {
                    millis(start - now) as i64
                } else {
                    -(millis(now - start) as i64)
                }
            }),
        }
    }

    fn update(
        &mut self,
        token: &str,
        completed: u32,
        position: u16,
        score: u32,
        finished_ms: Option<u64>,
        now: Instant,
    ) -> Result<u32, ApiError> {
        let member = self
            .members
            .get_mut(token)
            .filter(|member| member.player.connected)
            .ok_or(NOT_PLAYER)?;
        member.seen = now;
        let player = &mut member.player;
        if let Some(start) = self.start_at.filter(|start| *start <= now) {
            if completed > self.track.clips || position > 999 {
                return Err(BAD_REQUEST);
            }
            if player.finished_ms.is_none() && completed >= player.completed {
                let gained = completed - player.completed;
                if score < player.score || score - player.score > gained * MAX_POINTS_PER_CLIP {
                    return Err(BAD_REQUEST);
                }
                player.completed = completed;
                player.position = if completed == self.track.clips {
                    0
                } else {
                    position
                };
                player.score = score;
                if completed == self.track.clips {
                    let received = millis(now - start);
                    player.finished_ms = Some(
                        finished_ms
                            .filter(|&time| {
                                (received.saturating_sub(MAX_FINISH_REPORT_DELAY_MS)..=received)
                                    .contains(&time)
                            })
                            .unwrap_or(received),
                    );
                }
            }
        }
        Ok(player.id)
    }
}

fn random(bytes: &mut [u8]) -> Result<(), ApiError> {
    getrandom::fill(bytes).map_err(|_| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "Couldn’t open a room. Try again.",
        )
    })
}

fn validate(track: &Track) -> Result<(), ApiError> {
    let valid_name = |text: &str| !text.trim().is_empty() && text.encode_utf16().count() <= 200;
    if track.hash.len() != 64
        || !track
            .hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        || !valid_name(&track.title)
        || !valid_name(&track.artist)
        || !(1..=MAX_CLIPS).contains(&track.clips)
        || track.version.is_empty()
        || track.version.len() > 32
    {
        return Err(BAD_REQUEST);
    }
    Ok(())
}

fn prune(rooms: &mut HashMap<String, Room>, now: Instant) {
    rooms.retain(|_, room| {
        if now.duration_since(room.created) >= ROOM_LIFETIME {
            return false;
        }
        if room.start_at.is_none() {
            room.members
                .retain(|_, member| now.duration_since(member.seen) < IDLE_TIMEOUT);
            room.members.contains_key(&room.host)
        } else {
            for member in room.members.values_mut() {
                member.player.connected &= now.duration_since(member.seen) < IDLE_TIMEOUT;
            }
            room.members.values().any(|member| member.player.connected)
        }
    });
}

fn handle(
    rooms: &mut HashMap<String, Room>,
    command: Command,
    now: Instant,
) -> Result<Reply, ApiError> {
    prune(rooms, now);
    let mut reply = Reply {
        token: None,
        player_id: None,
        room: None,
        public_rooms: None,
    };
    let code = match command {
        Command::ListPublic => {
            let mut joinable: Vec<_> = rooms
                .iter()
                .filter(|(_, room)| {
                    room.public && room.start_at.is_none() && room.members.len() < MAX_PLAYERS
                })
                .collect();
            joinable.sort_by(|(_, a), (_, b)| b.created.cmp(&a.created));
            reply.public_rooms = Some(
                joinable
                    .into_iter()
                    .map(|(code, room)| PublicRoom {
                        code: code.clone(),
                        ranking: room.ranking,
                        title: room.track.title.clone(),
                        artist: room.track.artist.clone(),
                        difficulty: room.track.difficulty,
                        host: room.members[&room.host].player.name.clone(),
                        player_count: room.members.len(),
                        capacity: MAX_PLAYERS,
                    })
                    .collect(),
            );
            return Ok(reply);
        }
        Command::Host {
            name,
            track,
            bundled,
            public,
            ranking,
        } => {
            validate(&track)?;
            if !bundled {
                return Err((
                    StatusCode::BAD_REQUEST,
                    "Update Molo Typer and choose a bundled song to host a race.",
                ));
            }
            if rooms.len() >= MAX_ROOMS {
                return Err((
                    StatusCode::SERVICE_UNAVAILABLE,
                    "All rooms are occupied. Try again shortly.",
                ));
            }
            const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            let code = loop {
                let mut bytes = [0; 6];
                random(&mut bytes)?;
                let code: String = bytes
                    .iter()
                    .map(|byte| ALPHABET[(byte & 31) as usize] as char)
                    .collect();
                if !rooms.contains_key(&code) {
                    break code;
                }
            };
            let mut room = Room {
                track,
                public,
                ranking,
                created: now,
                start_at: None,
                host: String::new(),
                members: HashMap::new(),
                next_id: 1,
            };
            let (token, id) = room.add(name, now)?;
            room.host = token.clone();
            reply.token = Some(token);
            reply.player_id = Some(id);
            rooms.insert(code.clone(), room);
            code
        }
        Command::Inspect { code } => {
            if rooms.get(&code).ok_or(MISSING)?.start_at.is_some() {
                return Err(STARTED);
            }
            code
        }
        Command::Join {
            code,
            name,
            hash,
            clips,
            version,
            ranking,
        } => {
            let room = rooms.get_mut(&code).ok_or(MISSING)?;
            if room.start_at.is_some() {
                return Err(STARTED);
            }
            if room.track.hash != hash || room.track.clips != clips {
                return Err((
                    StatusCode::CONFLICT,
                    "Import the same song as the host and try again.",
                ));
            }
            if room.track.version != version {
                return Err((
                    StatusCode::CONFLICT,
                    "Use the same Molo Typer version as the host.",
                ));
            }
            if room.ranking != ranking {
                return Err((
                    StatusCode::CONFLICT,
                    "Update Molo Typer to join this finish-time race.",
                ));
            }
            let (token, id) = room.add(name, now)?;
            reply.token = Some(token);
            reply.player_id = Some(id);
            code
        }
        Command::Start { code, token } => {
            let room = rooms.get_mut(&code).ok_or(MISSING)?;
            if room.host != token {
                return Err((StatusCode::FORBIDDEN, "Only the host can start the race."));
            }
            if room.start_at.is_none() {
                if room.members.len() < 2 {
                    return Err((StatusCode::CONFLICT, "Wait for another player to join."));
                }
                room.start_at = Some(now + COUNTDOWN);
            }
            code
        }
        Command::Update {
            code,
            token,
            completed,
            position,
            score,
            finished_ms,
        } => {
            let room = rooms.get_mut(&code).ok_or(MISSING)?;
            reply.player_id =
                Some(room.update(&token, completed, position, score, finished_ms, now)?);
            code
        }
        Command::Leave { code, token } => {
            let room = rooms.get_mut(&code).ok_or(MISSING)?;
            if room.start_at.is_none() {
                if room.host == token {
                    rooms.remove(&code);
                } else {
                    room.members.remove(&token);
                }
            } else if let Some(member) = room.members.get_mut(&token) {
                member.player.connected = false;
            }
            return Ok(reply);
        }
    };
    reply.room = Some(rooms.get(&code).ok_or(MISSING)?.snapshot(code, now));
    Ok(reply)
}

async fn command(
    State(rooms): State<Rooms>,
    Json(command): Json<Command>,
) -> Result<Json<Reply>, ApiError> {
    let mut rooms = rooms.lock().unwrap();
    handle(&mut rooms, command, Instant::now()).map(Json)
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let address = std::env::var("MOLO_TYPER_BIND").unwrap_or_else(|_| "0.0.0.0:8080".into());
    let listener = tokio::net::TcpListener::bind(address).await?;
    let app = Router::new()
        .route(&format!("{API}/health"), get(|| async { "ok" }))
        .route(
            &format!("{API}/room"),
            post(command).layer(DefaultBodyLimit::max(4096)),
        )
        .with_state(Rooms::default());
    axum::serve(listener, app).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_matching_players_join_and_only_host_starts_a_shared_race() {
        let now = Instant::now();
        let mut rooms = HashMap::new();
        let track = Track {
            hash: "a".repeat(64),
            title: "Test".into(),
            artist: "Artist".into(),
            difficulty: Difficulty::Normal,
            clips: 2,
            version: "0.1.19".into(),
        };
        let host = handle(
            &mut rooms,
            Command::Host {
                name: "Host".into(),
                track: track.clone(),
                bundled: true,
                public: false,
                ranking: Ranking::Points,
            },
            now,
        )
        .unwrap();
        let host_token = host.token.unwrap();
        let code = host.room.unwrap().code;
        let start = |token| Command::Start {
            code: code.clone(),
            token,
        };
        let join = |hash| Command::Join {
            code: code.clone(),
            name: "Guest".into(),
            hash,
            clips: track.clips,
            version: track.version.clone(),
            ranking: Ranking::Points,
        };
        assert!(handle(&mut rooms, start(host_token.clone()), now).is_err());
        assert!(handle(&mut rooms, join("b".repeat(64)), now).is_err());
        let guest = handle(&mut rooms, join(track.hash.clone()), now).unwrap();
        let guest_token = guest.token.unwrap();
        assert!(handle(&mut rooms, start(guest_token.clone()), now).is_err());
        let started = handle(&mut rooms, start(host_token), now)
            .unwrap()
            .room
            .unwrap();
        assert_eq!(started.starts_in_ms, Some(4000));
        assert!(handle(&mut rooms, join(track.hash), now).is_err());
        let update = |completed, score| Command::Update {
            code: code.clone(),
            token: guest_token.clone(),
            completed,
            position: 10,
            score,
            finished_ms: None,
        };
        let early = handle(&mut rooms, update(1, 150), now)
            .unwrap()
            .room
            .unwrap();
        assert_eq!(early.players[1].completed, 0);
        let after = now + COUNTDOWN + Duration::from_millis(193);
        assert!(handle(&mut rooms, update(1, 1000), after).is_err());
        let live = handle(&mut rooms, update(1, 150), after)
            .unwrap()
            .room
            .unwrap();
        assert_eq!(live.players[0].name, "Guest");
        let finished = handle(&mut rooms, update(2, 300), after)
            .unwrap()
            .room
            .unwrap();
        assert_eq!(finished.players[0].finished_ms, Some(193));
        let duplicate = handle(&mut rooms, update(2, 399), after)
            .unwrap()
            .room
            .unwrap();
        assert_eq!(duplicate.players[0].score, 300);
        assert!(rooms.contains_key(&code));
        prune(&mut rooms, after + IDLE_TIMEOUT);
        assert!(rooms.is_empty());
    }

    #[test]
    fn public_directory_hides_private_full_started_and_expired_rooms() {
        let now = Instant::now();
        let mut rooms = HashMap::new();
        let track = Track {
            hash: "a".repeat(64),
            title: "Test".into(),
            artist: "Artist".into(),
            difficulty: Difficulty::Hard,
            clips: 2,
            version: "0.1.19".into(),
        };
        let host = |name: &str, bundled, public| Command::Host {
            name: name.into(),
            track: track.clone(),
            bundled,
            public,
            ranking: Ranking::Points,
        };
        let join = |code: &str, name: String| Command::Join {
            code: code.into(),
            name,
            hash: track.hash.clone(),
            clips: track.clips,
            version: track.version.clone(),
            ranking: Ranking::Points,
        };
        assert!(handle(&mut rooms, host("Loose", false, true), now).is_err());
        let private = handle(&mut rooms, host("Private", true, false), now)
            .unwrap()
            .room
            .unwrap();
        let public = handle(&mut rooms, host("Public", true, true), now).unwrap();
        let listed = public.room.unwrap();
        let listing = handle(&mut rooms, Command::ListPublic, now)
            .unwrap()
            .public_rooms
            .unwrap();
        assert_eq!(listing.len(), 1);
        assert_eq!(listing[0].code, listed.code);
        assert_eq!(listing[0].player_count, 1);
        assert!(handle(&mut rooms, join(&private.code, "Invitee".into()), now).is_ok());

        for guest in 1..MAX_PLAYERS {
            handle(
                &mut rooms,
                join(&listed.code, format!("Guest {guest}")),
                now,
            )
            .unwrap();
        }
        let empty = |rooms: &mut HashMap<String, Room>, at| {
            assert!(
                handle(rooms, Command::ListPublic, at)
                    .unwrap()
                    .public_rooms
                    .unwrap()
                    .is_empty()
            );
        };
        empty(&mut rooms, now);
        handle(
            &mut rooms,
            Command::Start {
                code: listed.code,
                token: public.token.unwrap(),
            },
            now,
        )
        .unwrap();
        empty(&mut rooms, now);
        let starting = handle(&mut rooms, host("Starting", true, true), now).unwrap();
        let code = starting.room.unwrap().code;
        handle(&mut rooms, join(&code, "Ready".into()), now).unwrap();
        handle(
            &mut rooms,
            Command::Start {
                code,
                token: starting.token.unwrap(),
            },
            now,
        )
        .unwrap();
        empty(&mut rooms, now);
        handle(&mut rooms, host("Expires", true, true), now).unwrap();
        empty(&mut rooms, now + IDLE_TIMEOUT);
    }

    #[test]
    fn ranking_uses_the_host_rule_and_keeps_unfinished_players_behind_finishers_in_time_rooms() {
        let now = Instant::now();
        let mut rooms = HashMap::new();
        let track = Track {
            hash: "a".repeat(64),
            title: "Test".into(),
            artist: "Artist".into(),
            difficulty: Difficulty::Normal,
            clips: 2,
            version: "0.1.19".into(),
        };
        let host = handle(
            &mut rooms,
            Command::Host {
                name: "Scorer".into(),
                track: track.clone(),
                bundled: true,
                public: true,
                ranking: Ranking::Time,
            },
            now,
        )
        .unwrap();
        let code = host.room.unwrap().code;
        let join = |name: &str, ranking| Command::Join {
            code: code.clone(),
            name: name.into(),
            hash: track.hash.clone(),
            clips: track.clips,
            version: track.version.clone(),
            ranking,
        };
        assert!(handle(&mut rooms, join("Older client", Ranking::Points), now).is_err());
        let faster = handle(&mut rooms, join("Faster", Ranking::Time), now)
            .unwrap()
            .token
            .unwrap();
        let unfinished = handle(&mut rooms, join("Still typing", Ranking::Time), now)
            .unwrap()
            .token
            .unwrap();
        let host = host.token.unwrap();
        handle(
            &mut rooms,
            Command::Start {
                code: code.clone(),
                token: host.clone(),
            },
            now,
        )
        .unwrap();
        let update = |token, completed, score, finished_ms| Command::Update {
            code: code.clone(),
            token,
            completed,
            position: 0,
            score,
            finished_ms,
        };
        let start = now + COUNTDOWN;
        handle(&mut rooms, update(unfinished, 1, 200, None), start).unwrap();
        handle(
            &mut rooms,
            update(host, 2, 350, Some(5_000)),
            start + Duration::from_secs(4),
        )
        .unwrap();
        let later = start + Duration::from_millis(4100);
        let timed = handle(&mut rooms, update(faster, 2, 200, Some(2400)), later)
            .unwrap()
            .room
            .unwrap();
        assert_eq!(timed.players[0].finished_ms, Some(2400));
        assert_eq!(timed.players[1].finished_ms, Some(4000));
        assert_eq!(
            timed
                .players
                .iter()
                .map(|player| player.name.as_str())
                .collect::<Vec<_>>(),
            ["Faster", "Scorer", "Still typing"]
        );
        let room = rooms.get_mut(&code).unwrap();
        room.ranking = Ranking::Points;
        let scored = room.snapshot(code, later);
        assert_eq!(scored.players[0].name, "Scorer");
    }
}
