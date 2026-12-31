//! Terminal host: a small background process that owns shells so they outlive
//! the app (Code-6un.3).
//!
//! The host is this same executable started with `--pty-host <socket>`. It
//! holds the PTYs, keeps draining their output into a bounded history, and
//! serves one or more app processes over a Unix socket. When the app quits,
//! crashes or is replaced by an update, the host and its shells keep running;
//! the next launch attaches to them and replays the history.
//!
//! What it does not survive: logout, restart, shutdown, or the host itself
//! being killed. Each terminal is known only by a random key held in the
//! host's memory, so a pane can never be attached to anything but the exact
//! shell it started; if the host is gone the key is simply unknown.
//!
//! Protocol (version 1): one JSON object per line.
//!   request   {"id":N,"op":"…",…}      → {"id":N,"ok":true,"result":…}
//!                                       → {"id":N,"ok":false,"error":"…"}
//!   event     {"event":"data","key":K,"data":"…","replay":bool}
//!             {"event":"exit","key":K}
//!             {"event":"taken","key":K}   another client attached this terminal
//!   {"op":"ack","key":K,"bytes":N} says how much a view has shown, for a view
//!   that asked for it with "flow":true on spawn or attach (0.3.2).
//! Changes must stay additive: an updated app has to talk to a host that an
//! older version started.

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use crate::pty::{OutputFlow, FLOW_MAX_WAIT};

pub const PROTOCOL: u64 = 1;
pub const HOST_FLAG: &str = "--pty-host";
/// Output kept per terminal for replay on attach.
const HISTORY_BYTES: usize = 512 * 1024;
const MAX_TERMINALS: usize = 64;
/// A host with no terminals and no app connected exits after this long.
const IDLE_EXIT: Duration = Duration::from_secs(20);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ── terminal modes ──────────────────────────────────────────────────────────
// A program that switched to the alternate screen or turned on mouse reporting
// did so once, possibly long before the history that is replayed. The host
// tracks those switches and restates them after a replay.

const TRACKED_MODES: &[u32] = &[1, 25, 47, 1000, 1002, 1003, 1004, 1005, 1006, 1015, 1047, 1049, 2004];

/// Record every `CSI ? … h` / `CSI ? … l` in `text` for the modes we track.
fn track_modes(modes: &mut BTreeMap<u32, bool>, text: &str) {
    let bytes = text.as_bytes();
    let mut index = 0;
    while let Some(offset) = text[index..].find("\u{1b}[?") {
        let start = index + offset + 3;
        let mut end = start;
        while end < bytes.len() && (bytes[end].is_ascii_digit() || bytes[end] == b';') {
            end += 1;
        }
        if end < bytes.len() && (bytes[end] == b'h' || bytes[end] == b'l') {
            let on = bytes[end] == b'h';
            for mode in text[start..end].split(';').filter_map(|part| part.parse::<u32>().ok()) {
                if TRACKED_MODES.contains(&mode) {
                    modes.insert(mode, on);
                }
            }
        }
        index = end.min(bytes.len());
        if index >= bytes.len() {
            break;
        }
    }
}

/// Escape sequences that put a fresh terminal into the recorded modes.
fn restate_modes(modes: &BTreeMap<u32, bool>) -> String {
    modes
        .iter()
        // Off is a new terminal's default for everything but the cursor (25).
        .filter(|(mode, on)| **on != (**mode == 25))
        .map(|(mode, on)| format!("\u{1b}[?{mode}{}", if *on { 'h' } else { 'l' }))
        .collect()
}

// ── host ────────────────────────────────────────────────────────────────────

/// Lines waiting for one app, written by a thread of their own. An app that
/// stops reading (frozen, suspended) must not hold a lock another app or
/// another terminal needs, so queueing never blocks.
struct ClientLink {
    waiting: Mutex<Waiting>,
    changed: std::sync::Condvar,
    stream: UnixStream,
}

#[derive(Default)]
struct Waiting {
    lines: VecDeque<String>,
    bytes: usize,
    closed: bool,
}

type ClientWriter = Arc<ClientLink>;

/// A terminal pauses while its app has this much unread.
const CLIENT_QUEUE_BYTES: usize = 1024 * 1024;

impl ClientLink {
    fn start(stream: UnixStream) -> std::io::Result<ClientWriter> {
        let mut out = stream.try_clone()?;
        let link = Arc::new(Self { waiting: Mutex::default(), changed: std::sync::Condvar::new(), stream });
        let queue = link.clone();
        std::thread::spawn(move || loop {
            let line = {
                let mut waiting = lock(&queue.waiting);
                loop {
                    if let Some(line) = waiting.lines.pop_front() {
                        break line;
                    }
                    if waiting.closed {
                        return;
                    }
                    waiting = queue.changed.wait(waiting).unwrap_or_else(|poisoned| poisoned.into_inner());
                }
            };
            let sent = out.write_all(line.as_bytes()).is_ok();
            lock(&queue.waiting).bytes -= line.len();
            queue.changed.notify_all();
            if !sent {
                queue.close();
                return;
            }
        });
        Ok(link)
    }

    /// The app is gone, or cannot be written to. Unblocks a write in progress.
    fn close(&self) {
        let mut waiting = lock(&self.waiting);
        waiting.closed = true;
        waiting.lines.clear();
        drop(waiting);
        let _ = self.stream.shutdown(std::net::Shutdown::Both);
        self.changed.notify_all();
    }

    /// False when the app still has too much unread after `max_wait`.
    fn has_room(&self, max_wait: Duration) -> bool {
        let waiting = lock(&self.waiting);
        let full = |waiting: &mut Waiting| !waiting.closed && waiting.bytes > CLIENT_QUEUE_BYTES;
        match self.changed.wait_timeout_while(waiting, max_wait, full) {
            Ok((_, result)) => !result.timed_out(),
            Err(_) => true,
        }
    }
}

fn send(link: &ClientWriter, message: &Value) -> bool {
    let mut line = message.to_string();
    line.push('\n');
    let mut waiting = lock(&link.waiting);
    if waiting.closed {
        return false;
    }
    waiting.bytes += line.len();
    waiting.lines.push_back(line);
    drop(waiting);
    link.changed.notify_all();
    true
}

struct Output {
    history: VecDeque<String>,
    history_bytes: usize,
    modes: BTreeMap<u32, bool>,
    subscriber: Option<(u64, ClientWriter)>,
    paced: bool,
}

struct HostTerminal {
    master: Mutex<Box<dyn MasterPty + Send>>,
    /// Typed input, written by the terminal's own thread. A program that is not
    /// reading blocks that write, and must not block requests for other panes.
    input: mpsc::Sender<Vec<u8>>,
    child: Mutex<Box<dyn portable_pty::Child + Send + Sync>>,
    pid: Option<u32>,
    size: Mutex<(u16, u16)>,
    output: Mutex<Output>,
    /// Used only while the attached app asked for it: an older app never acknowledges.
    flow: OutputFlow,
}

struct Host {
    terminals: Mutex<HashMap<String, Arc<HostTerminal>>>,
    clients: AtomicUsize,
    idle_since: Mutex<Instant>,
}

fn valid_key(key: &str) -> bool {
    (8..=128).contains(&key.len()) && key.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn text<'a>(request: &'a Value, field: &str) -> Result<&'a str, String> {
    request.get(field).and_then(Value::as_str).ok_or_else(|| format!("missing {field}"))
}

/// The app returns `ack` for what it has shown. Absent from apps before 0.3.2.
fn wants_flow(request: &Value) -> bool {
    request.get("flow").and_then(Value::as_bool) == Some(true)
}

fn dimension(request: &Value, field: &str) -> u16 {
    request.get(field).and_then(Value::as_u64).map_or(1, |value| value.clamp(1, 2000) as u16)
}

impl Host {
    fn terminal(&self, request: &Value) -> Result<Arc<HostTerminal>, String> {
        let key = text(request, "key")?;
        lock(&self.terminals).get(key).cloned().ok_or_else(|| "no such terminal".to_string())
    }

    fn spawn(self: &Arc<Self>, request: &Value, client: (u64, ClientWriter)) -> Result<Value, String> {
        let key = text(request, "key")?.to_string();
        if !valid_key(&key) {
            return Err("invalid terminal key".into());
        }
        let cwd = text(request, "cwd")?.to_string();
        let (cols, rows) = (dimension(request, "cols"), dimension(request, "rows"));
        let mut terminals = lock(&self.terminals);
        if terminals.contains_key(&key) {
            return Err("terminal key already in use".into());
        }
        if terminals.len() >= MAX_TERMINALS {
            return Err("Terminal capacity reached. Close a pane before opening another.".into());
        }
        let pair = native_pty_system()
            .openpty(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
            .map_err(|error| format!("openpty failed: {error}"))?;
        let mut writer = pair.master.take_writer().map_err(|error| error.to_string())?;
        let mut reader = pair.master.try_clone_reader().map_err(|error| error.to_string())?;
        let mut command = CommandBuilder::new("zsh");
        command.arg("-il");
        command.cwd(&cwd);
        // Optional and additive: an older app sends no cmdColor.
        let cmd_color = request.get("cmdColor").and_then(Value::as_str);
        // The same for presenceFile (0.2.9).
        let presence_file = request.get("presenceFile").and_then(Value::as_str);
        crate::pty::configure_pane_command(&mut command, pair.master.as_ref(), cmd_color, presence_file);
        let child = pair.slave.spawn_command(command).map_err(|error| format!("spawn failed: {error}"))?;
        let pid = child.process_id();
        drop(pair.slave);
        let (input, typed) = mpsc::channel::<Vec<u8>>();
        std::thread::spawn(move || {
            // Ends when the terminal is dropped, or when its program is gone.
            for bytes in typed {
                if writer.write_all(&bytes).and_then(|()| writer.flush()).is_err() {
                    break;
                }
            }
        });
        let paced = wants_flow(request);
        let terminal = Arc::new(HostTerminal {
            master: Mutex::new(pair.master),
            input,
            flow: OutputFlow::default(),
            child: Mutex::new(child),
            pid,
            size: Mutex::new((cols, rows)),
            output: Mutex::new(Output { history: VecDeque::new(), history_bytes: 0, modes: BTreeMap::new(), subscriber: Some(client), paced }),
        });
        terminals.insert(key.clone(), terminal.clone());
        drop(terminals);

        let host = self.clone();
        std::thread::spawn(move || {
            let mut decoder = crate::pty::Utf8Stream::default();
            let mut buffer = [0u8; 16384];
            loop {
                terminal.flow.wait_for_room(FLOW_MAX_WAIT);
                let data = match reader.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(count) => decoder.push(&buffer[..count]),
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                };
                if !data.is_empty() {
                    terminal.record(&key, data);
                    terminal.wait_for_reader();
                }
            }
            let tail = decoder.finish();
            if !tail.is_empty() {
                terminal.record(&key, tail);
            }
            // Gone for good: an exited shell is not kept for a later attach.
            lock(&host.terminals).remove(&key);
            if let Some((_, writer)) = lock(&terminal.output).subscriber.take() {
                send(&writer, &json!({ "event": "exit", "key": key }));
            }
            let _ = lock(&terminal.child).wait();
            host.touch();
        });
        Ok(json!({ "pid": pid }))
    }

    fn attach(&self, request: &Value, client: (u64, ClientWriter)) -> Result<Value, String> {
        let key = text(request, "key")?;
        let terminal = self.terminal(request)?;
        {
            // Held across the replay so no output is lost or delivered twice.
            let mut output = lock(&terminal.output);
            if let Some((previous, writer)) = output.subscriber.take() {
                if previous != client.0 {
                    send(&writer, &json!({ "event": "taken", "key": key }));
                }
            }
            let mut replay: String = output.history.iter().map(String::as_str).collect();
            replay.push_str(&restate_modes(&output.modes));
            send(&client.1, &json!({ "event": "data", "key": key, "data": replay, "replay": true }));
            output.subscriber = Some(client);
            output.paced = wants_flow(request);
            // What the last view had not shown yet is part of the replay now.
            terminal.flow.reset();
        }
        let (cols, rows) = *lock(&terminal.size);
        Ok(json!({ "pid": terminal.pid, "cols": cols, "rows": rows }))
    }

    fn handle(self: &Arc<Self>, request: &Value, client: (u64, ClientWriter)) -> Result<Value, String> {
        match text(request, "op")? {
            "hello" => Ok(json!({ "protocol": PROTOCOL, "flow": true, "pid": std::process::id(), "version": env!("CARGO_PKG_VERSION") })),
            "spawn" => self.spawn(request, client),
            "attach" => self.attach(request, client),
            "alive" => {
                let terminals = lock(&self.terminals);
                let keys: Vec<&str> = request
                    .get("keys")
                    .and_then(Value::as_array)
                    .map(|keys| keys.iter().filter_map(Value::as_str).filter(|key| terminals.contains_key(*key)).collect())
                    .unwrap_or_default();
                Ok(json!(keys))
            }
            "write" => {
                let terminal = self.terminal(request)?;
                terminal.input.send(text(request, "data")?.as_bytes().to_vec()).map_err(|_| "this terminal has ended")?;
                Ok(Value::Null)
            }
            "ack" => {
                let terminal = self.terminal(request)?;
                terminal.flow.acknowledged(request.get("bytes").and_then(Value::as_u64).unwrap_or(0) as usize);
                Ok(Value::Null)
            }
            "resize" => {
                let terminal = self.terminal(request)?;
                let (cols, rows) = (dimension(request, "cols"), dimension(request, "rows"));
                let unchanged = *lock(&terminal.size) == (cols, rows);
                lock(&terminal.master)
                    .resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
                    .map_err(|error| error.to_string())?;
                *lock(&terminal.size) = (cols, rows);
                // A program redraws on a size change. After an attach the size
                // is often the same, and it still has to redraw for the new view.
                if unchanged && request.get("redraw").and_then(Value::as_bool) == Some(true) {
                    let group = lock(&terminal.master).process_group_leader();
                    if let Some(group) = group {
                        // SAFETY: signalling a process group we started; a stale id only fails.
                        unsafe { libc::killpg(group, libc::SIGWINCH) };
                    }
                }
                Ok(Value::Null)
            }
            "snapshot" => {
                let terminal = self.terminal(request)?;
                let (cols, rows) = *lock(&terminal.size);
                Ok(json!({ "pid": terminal.pid, "cols": cols, "rows": rows }))
            }
            "foreground" => {
                let terminal = self.terminal(request)?;
                let want_session = request.get("wantSession").and_then(Value::as_bool) == Some(true);
                // Drop the PTY master lock before scanning processes or calling lsof.
                let group = lock(&terminal.master).process_group_leader();
                // Additive fields: an older app ignores `program` and `cwd`.
                let found = crate::pty::foreground_of_group(group, want_session);
                Ok(json!({ "cli": found.cli, "sessionId": found.session_id, "program": found.program, "cwd": found.cwd }))
            }
            "kill" => {
                if let Some(terminal) = lock(&self.terminals).remove(text(request, "key")?) {
                    let mut child = lock(&terminal.child);
                    let _ = child.kill();
                }
                self.touch();
                Ok(Value::Null)
            }
            other => Err(format!("unknown operation {other}")),
        }
    }

    fn touch(&self) {
        *lock(&self.idle_since) = Instant::now();
    }

    fn idle(&self) -> bool {
        self.clients.load(Ordering::SeqCst) == 0 && lock(&self.terminals).is_empty() && lock(&self.idle_since).elapsed() >= IDLE_EXIT
    }
}

impl HostTerminal {
    /// Pause this terminal, and only this one, while its app is behind. Ends as
    /// soon as the app catches up, goes away, or another one takes over.
    fn wait_for_reader(&self) {
        loop {
            let subscriber = lock(&self.output).subscriber.as_ref().map(|(_, link)| link.clone());
            match subscriber {
                Some(link) if !link.has_room(FLOW_MAX_WAIT) => {}
                _ => return,
            }
        }
    }

    fn record(&self, key: &str, data: String) {
        let mut output = lock(&self.output);
        track_modes(&mut output.modes, &data);
        if let Some((_, writer)) = &output.subscriber {
            if send(writer, &json!({ "event": "data", "key": key, "data": data })) {
                if output.paced {
                    self.flow.sent(data.len());
                }
            } else {
                output.subscriber = None;
                self.flow.reset();
            }
        }
        output.history_bytes += data.len();
        output.history.push_back(data);
        while output.history_bytes > HISTORY_BYTES && output.history.len() > 1 {
            if let Some(dropped) = output.history.pop_front() {
                output.history_bytes -= dropped.len();
            }
        }
    }
}

fn answer(host: &Arc<Host>, request: &Value, client: (u64, ClientWriter)) -> bool {
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let writer = client.1.clone();
    let response = match host.handle(request, client) {
        Ok(result) => json!({ "id": id, "ok": true, "result": result }),
        Err(error) => json!({ "id": id, "ok": false, "error": error }),
    };
    send(&writer, &response)
}

fn serve_client(host: Arc<Host>, stream: UnixStream, client_id: u64) {
    let Ok(read_half) = stream.try_clone() else { return };
    let Ok(writer) = ClientLink::start(stream) else { return };
    host.clients.fetch_add(1, Ordering::SeqCst);
    for line in BufReader::new(read_half).lines() {
        let Ok(line) = line else { break };
        let Ok(request) = serde_json::from_str::<Value>(&line) else { continue };
        // Looking at processes takes a while; typing in another pane must not wait for it.
        if request.get("op").and_then(Value::as_str) == Some("foreground") {
            let (host, writer) = (host.clone(), writer.clone());
            std::thread::spawn(move || answer(&host, &request, (client_id, writer)));
        } else if !answer(&host, &request, (client_id, writer.clone())) {
            break;
        }
    }
    writer.close();
    // The app went away. Its terminals keep running and keep their history.
    for terminal in lock(&host.terminals).values() {
        let mut output = lock(&terminal.output);
        if output.subscriber.as_ref().is_some_and(|(id, _)| *id == client_id) {
            output.subscriber = None;
            terminal.flow.reset();
        }
    }
    host.clients.fetch_sub(1, Ordering::SeqCst);
    host.touch();
}

/// The lock that goes with a socket. Waits a moment for a host that is just leaving.
fn own_socket(socket: &Path, max_wait: Duration) -> Option<std::fs::File> {
    use std::os::fd::AsRawFd;
    let file = std::fs::File::create(socket.with_extension("lock")).ok()?;
    let deadline = Instant::now() + max_wait;
    loop {
        // SAFETY: a valid descriptor, owned by `file`.
        if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } == 0 {
            return Some(file);
        }
        if Instant::now() >= deadline {
            return None;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Run the host until it has been idle for a while. Never returns normally.
pub fn run_host(socket: &Path) -> ! {
    // Detach from whatever started us: its exit must not take the shells along.
    // SAFETY: plain libc calls with no pointers.
    unsafe {
        libc::setsid();
        libc::signal(libc::SIGHUP, libc::SIG_IGN);
        libc::signal(libc::SIGPIPE, libc::SIG_IGN);
    }
    // One host per socket: a second one would take the name away from the first
    // and leave its shells out of reach. Held until this process ends.
    let Some(_owner) = own_socket(socket, Duration::from_secs(3)) else { std::process::exit(0) };
    let _ = std::fs::remove_file(socket);
    let listener = match UnixListener::bind(socket) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("[pty-host] bind {}: {error}", socket.display());
            std::process::exit(1);
        }
    };
    let _ = std::fs::set_permissions(socket, std::os::unix::fs::PermissionsExt::from_mode(0o600));
    let host = Arc::new(Host { terminals: Mutex::new(HashMap::new()), clients: AtomicUsize::new(0), idle_since: Mutex::new(Instant::now()) });
    {
        let host = host.clone();
        let socket = socket.to_path_buf();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(2));
            if host.idle() {
                let _ = std::fs::remove_file(&socket);
                std::process::exit(0);
            }
        });
    }
    let mut next_client = 1u64;
    for stream in listener.incoming().flatten() {
        let host = host.clone();
        let client_id = next_client;
        next_client += 1;
        std::thread::spawn(move || serve_client(host, stream, client_id));
    }
    std::process::exit(0)
}

// ── client (inside the app) ─────────────────────────────────────────────────

const UNREACHABLE: &str = "terminal host is not reachable";

pub enum HostEvent {
    Data { data: String, replay: bool },
    Exit,
    Taken,
}
type Sink = Box<dyn Fn(HostEvent) + Send + Sync>;

pub struct HostClient {
    writer: Mutex<UnixStream>,
    next_request: AtomicU64,
    pending: Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>,
    sinks: Mutex<HashMap<String, Sink>>,
    /// The host understands `ack`. False for a host started by an app before 0.3.2.
    flow: AtomicBool,
    gone: AtomicBool,
}

impl HostClient {
    fn connect(socket: &Path) -> std::io::Result<Arc<Self>> {
        let stream = UnixStream::connect(socket)?;
        let reader = stream.try_clone()?;
        let client = Arc::new(Self {
            writer: Mutex::new(stream),
            next_request: AtomicU64::new(1),
            pending: Mutex::new(HashMap::new()),
            sinks: Mutex::new(HashMap::new()),
            flow: AtomicBool::new(false),
            gone: AtomicBool::new(false),
        });
        let dispatch = client.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(reader).lines() {
                let Ok(line) = line else { break };
                let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
                dispatch.dispatch(message);
            }
            // The host is gone: every terminal it held has ended, and nobody is answering.
            dispatch.gone.store(true, Ordering::SeqCst);
            lock(&dispatch.pending).clear();
            for (_, sink) in lock(&dispatch.sinks).drain() {
                sink(HostEvent::Exit);
            }
        });
        Ok(client)
    }

    fn dispatch(&self, mut message: Value) {
        if let Some(event) = message.get("event").and_then(Value::as_str).map(str::to_string) {
            let Some(key) = message.get("key").and_then(Value::as_str).map(str::to_string) else { return };
            let ended = event != "data";
            let sinks = lock(&self.sinks);
            if let Some(sink) = sinks.get(&key) {
                sink(match event.as_str() {
                    "data" => HostEvent::Data {
                        replay: message.get("replay").and_then(Value::as_bool) == Some(true),
                        data: match message.get_mut("data").map(Value::take) {
                            Some(Value::String(data)) => data,
                            _ => String::new(),
                        },
                    },
                    "taken" => HostEvent::Taken,
                    _ => HostEvent::Exit,
                });
            }
            drop(sinks);
            if ended {
                lock(&self.sinks).remove(&key);
            }
            return;
        }
        let Some(id) = message.get("id").and_then(Value::as_u64) else { return };
        if let Some(reply) = lock(&self.pending).remove(&id) {
            let _ = reply.send(if message.get("ok").and_then(Value::as_bool) == Some(true) {
                Ok(message.get_mut("result").map(Value::take).unwrap_or(Value::Null))
            } else {
                Err(message.get("error").and_then(Value::as_str).unwrap_or("terminal host error").to_string())
            });
        }
    }

    /// Send one request and wait for its answer. Call from a blocking context.
    pub fn request(&self, mut request: Value) -> Result<Value, String> {
        let id = self.next_request.fetch_add(1, Ordering::SeqCst);
        request["id"] = json!(id);
        let (reply, answer) = mpsc::channel();
        lock(&self.pending).insert(id, reply);
        let mut line = request.to_string();
        line.push('\n');
        if let Err(error) = lock(&self.writer).write_all(line.as_bytes()) {
            lock(&self.pending).remove(&id);
            return Err(format!("{UNREACHABLE}: {error}"));
        }
        // The host may have gone between the last answer and this question.
        if self.gone.load(Ordering::SeqCst) {
            lock(&self.pending).remove(&id);
        }
        answer.recv_timeout(REQUEST_TIMEOUT).unwrap_or_else(|error| {
            lock(&self.pending).remove(&id);
            Err(match error {
                mpsc::RecvTimeoutError::Disconnected => format!("{UNREACHABLE}: it has ended"),
                mpsc::RecvTimeoutError::Timeout => "terminal host did not answer".into(),
            })
        })
    }

    pub fn has_flow(&self) -> bool {
        self.flow.load(Ordering::SeqCst)
    }

    /// The view has shown this much of a terminal's output. Nobody waits for an answer.
    pub fn acknowledge(&self, key: &str, bytes: usize) {
        if bytes == 0 || !self.has_flow() {
            return;
        }
        let mut line = json!({ "op": "ack", "key": key, "bytes": bytes }).to_string();
        line.push('\n');
        let _ = lock(&self.writer).write_all(line.as_bytes());
    }

    /// Route a terminal's events. Register before `spawn` or `attach`.
    pub fn listen(&self, key: &str, sink: Sink) {
        lock(&self.sinks).insert(key.to_string(), sink);
    }

    pub fn forget(&self, key: &str) {
        lock(&self.sinks).remove(key);
    }
}

/// Start the host process: this executable in host mode, detached.
fn start_host(socket: &Path) -> Result<(), String> {
    use std::os::unix::process::CommandExt;
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    std::process::Command::new(executable)
        .arg(HOST_FLAG)
        .arg(socket)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .process_group(0)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("could not start the terminal host: {error}"))
}

/// Check that both sides speak the same protocol, and learn what this host can do.
fn hello(client: Arc<HostClient>) -> Result<Arc<HostClient>, String> {
    let answer = client.request(json!({ "op": "hello" }))?;
    match answer.get("protocol").and_then(Value::as_u64) {
        Some(PROTOCOL) => {
            client.flow.store(answer.get("flow").and_then(Value::as_bool) == Some(true), Ordering::SeqCst);
            Ok(client)
        }
        other => Err(format!("terminal host speaks protocol {other:?}, expected {PROTOCOL}")),
    }
}

/// Connect to the host at `socket`, starting one when none answers.
pub fn connect_or_start(socket: &Path, start: impl Fn(&Path) -> Result<(), String>) -> Result<Arc<HostClient>, String> {
    if let Ok(client) = HostClient::connect(socket) {
        match hello(client) {
            // It was just leaving: start another.
            Err(error) if error.starts_with(UNREACHABLE) => {}
            answer => return answer,
        }
    }
    start(socket)?;
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match HostClient::connect(socket) {
            Ok(client) => match hello(client) {
                Err(error) if error.starts_with(UNREACHABLE) && Instant::now() < deadline => std::thread::sleep(Duration::from_millis(50)),
                answer => return answer,
            },
            Err(error) if Instant::now() >= deadline => return Err(format!("terminal host did not start: {error}")),
            Err(_) => std::thread::sleep(Duration::from_millis(50)),
        }
    }
}

/// Where the host listens. Unix socket paths are short, so the app-data
/// folder is used only when it fits; otherwise a private folder under /tmp.
pub fn socket_path(app_data: &Path) -> PathBuf {
    let name = if cfg!(debug_assertions) { "pty-host-dev.sock" } else { "pty-host.sock" };
    let preferred = app_data.join(name);
    if preferred.as_os_str().len() < 100 {
        return preferred;
    }
    // SAFETY: getuid has no failure mode.
    let dir = PathBuf::from(format!("/tmp/beads-station-{}", unsafe { libc::getuid() }));
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::set_permissions(&dir, std::os::unix::fs::PermissionsExt::from_mode(0o700));
    dir.join(name)
}

static CLIENT: Mutex<Option<Arc<HostClient>>> = Mutex::new(None);

/// The app's connection to the host, made (and the host started) on first use.
pub fn client(app_data: &Path) -> Result<Arc<HostClient>, String> {
    let mut slot = lock(&CLIENT);
    if let Some(client) = slot.as_ref() {
        // A dead connection answers nothing; replace it.
        if client.request(json!({ "op": "alive", "keys": [] })).is_ok() {
            return Ok(client.clone());
        }
    }
    std::fs::create_dir_all(app_data).map_err(|error| error.to_string())?;
    let client = connect_or_start(&socket_path(app_data), start_host)?;
    *slot = Some(client.clone());
    Ok(client)
}

/// The existing connection, if there is one. Never starts a host.
pub fn existing_client(app_data: &Path) -> Option<Arc<HostClient>> {
    let mut slot = lock(&CLIENT);
    if let Some(client) = slot.as_ref().filter(|client| !client.gone.load(Ordering::SeqCst)) {
        return Some(client.clone());
    }
    // None, or a host that has ended since: another one may be there by now.
    *slot = None;
    let client = hello(HostClient::connect(&socket_path(app_data)).ok()?).ok()?;
    *slot = Some(client.clone());
    Some(client)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_and_restates_screen_and_mouse_modes() {
        let mut modes = BTreeMap::new();
        track_modes(&mut modes, "hello\u{1b}[?1049h\u{1b}[?1000;1006h\u{1b}[?25l text \u{1b}[?2004h");
        assert_eq!(restate_modes(&modes), "\u{1b}[?25l\u{1b}[?1000h\u{1b}[?1006h\u{1b}[?1049h\u{1b}[?2004h");
        track_modes(&mut modes, "\u{1b}[?1049l\u{1b}[?25h\u{1b}[?1000l\u{1b}[?1006l\u{1b}[?2004l\u{1b}[?9999h");
        assert_eq!(restate_modes(&modes), "");
        // An unfinished sequence at the end of a read is ignored, not misread.
        track_modes(&mut modes, "\u{1b}[?10");
        assert_eq!(restate_modes(&modes), "");
    }

    #[test]
    fn keys_are_opaque_tokens() {
        assert!(valid_key("2c975569-13c1-43b2-8e7a-f88d6138d7d8"));
        assert!(!valid_key("short"));
        assert!(!valid_key("../../../../etc/passwd"));
    }

    /// An in-process host on a private socket, as the real one behaves.
    fn test_host(name: &str) -> PathBuf {
        let socket = PathBuf::from(format!("/tmp/bs-pty-host-{name}-{}.sock", std::process::id()));
        let _ = std::fs::remove_file(&socket);
        let listener = UnixListener::bind(&socket).unwrap();
        let host = Arc::new(Host { terminals: Mutex::new(HashMap::new()), clients: AtomicUsize::new(0), idle_since: Mutex::new(Instant::now()) });
        std::thread::spawn(move || {
            let mut next = 1;
            for stream in listener.incoming().flatten() {
                let host = host.clone();
                let id = next;
                next += 1;
                std::thread::spawn(move || serve_client(host, stream, id));
            }
        });
        socket
    }

    fn collect(client: &HostClient, key: &str) -> (Arc<Mutex<String>>, Arc<Mutex<Vec<&'static str>>>) {
        let output = Arc::new(Mutex::new(String::new()));
        let ended = Arc::new(Mutex::new(Vec::new()));
        let (sink_output, sink_ended) = (output.clone(), ended.clone());
        client.listen(key, Box::new(move |event| match event {
            HostEvent::Data { data, replay } => {
                let mut output = lock(&sink_output);
                if replay {
                    output.push_str("<replay>");
                }
                output.push_str(&data);
            }
            HostEvent::Exit => lock(&sink_ended).push("exit"),
            HostEvent::Taken => lock(&sink_ended).push("taken"),
        }));
        (output, ended)
    }

    fn wait_until(what: &str, check: impl Fn() -> bool) {
        for _ in 0..200 {
            if check() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("timed out waiting for {what}");
    }

    const KEY: &str = "test-terminal-0001";

    #[test]
    fn a_shell_outlives_its_client_and_replays_to_the_next_one() {
        let socket = test_host("survive");
        let first = connect_or_start(&socket, |_| Err("no host".into())).unwrap();
        let (output, _) = collect(&first, KEY);
        let pid = first.request(json!({ "op": "spawn", "key": KEY, "cwd": "/tmp", "cols": 80, "rows": 24 })).unwrap()["pid"].as_u64().unwrap();
        first.request(json!({ "op": "write", "key": KEY, "data": "export BS_MARK=kept; echo first-$BS_MARK\r" })).unwrap();
        wait_until("first output", || lock(&output).contains("first-kept"));
        assert!(first.request(json!({ "op": "spawn", "key": KEY, "cwd": "/tmp" })).is_err(), "a key names one shell only");

        // The app quits: its connection closes, nothing else is said.
        lock(&first.writer).shutdown(std::net::Shutdown::Both).unwrap();
        drop(first);
        std::thread::sleep(Duration::from_millis(200));

        let second = connect_or_start(&socket, |_| Err("no host".into())).unwrap();
        assert_eq!(second.request(json!({ "op": "alive", "keys": [KEY, "unknown-key-0000"] })).unwrap(), json!([KEY]));
        let (output, ended) = collect(&second, KEY);
        let attached = second.request(json!({ "op": "attach", "key": KEY })).unwrap();
        assert_eq!(attached["pid"].as_u64(), Some(pid), "the same process, not a new shell");
        assert!(lock(&output).starts_with("<replay>"));
        assert!(lock(&output).contains("first-kept"), "history is replayed");

        // Same shell state, and live output after the replay is not marked as replay.
        second.request(json!({ "op": "write", "key": KEY, "data": "echo second-$BS_MARK\r" })).unwrap();
        wait_until("output after attach", || lock(&output).contains("second-kept"));
        assert_eq!(lock(&output).matches("<replay>").count(), 1);
        second.request(json!({ "op": "resize", "key": KEY, "cols": 100, "rows": 30, "redraw": true })).unwrap();
        assert_eq!(second.request(json!({ "op": "snapshot", "key": KEY })).unwrap()["cols"], 100);

        second.request(json!({ "op": "kill", "key": KEY })).unwrap();
        wait_until("exit event", || lock(&ended).contains(&"exit"));
        assert_eq!(second.request(json!({ "op": "alive", "keys": [KEY] })).unwrap(), json!([]));
        assert!(second.request(json!({ "op": "attach", "key": KEY })).is_err(), "a dead shell is never attached");
        let _ = std::fs::remove_file(socket);
    }

    #[test]
    fn a_program_that_does_not_read_its_input_blocks_nobody_else() {
        let socket = test_host("blocked");
        let client = connect_or_start(&socket, |_| Err("no host".into())).unwrap();
        let (busy, idle) = ("test-terminal-0003", "test-terminal-0004");
        let (busy_output, _) = collect(&client, busy);
        let (output, _) = collect(&client, idle);
        for key in [busy, idle] {
            client.request(json!({ "op": "spawn", "key": key, "cwd": "/tmp", "cols": 80, "rows": 24 })).unwrap();
        }
        client.request(json!({ "op": "write", "key": busy, "data": "stty raw -echo; echo is-$((40+2)); sleep 30\r" })).unwrap();
        wait_until("the busy program", || lock(&busy_output).contains("is-42"));
        let asked = Instant::now();
        client.request(json!({ "op": "write", "key": busy, "data": "x".repeat(200_000) })).unwrap();
        client.request(json!({ "op": "write", "key": idle, "data": "echo still-$((40+3))\r" })).unwrap();
        wait_until("the other terminal", || lock(&output).contains("still-43"));
        assert!(asked.elapsed() < Duration::from_secs(4), "took {:?}", asked.elapsed());
        for key in [busy, idle] {
            client.request(json!({ "op": "kill", "key": key })).unwrap();
        }
        let _ = std::fs::remove_file(socket);
    }

    #[test]
    fn output_waits_for_a_view_that_acknowledges_and_never_for_an_older_app() {
        let socket = test_host("flow");
        let client = connect_or_start(&socket, |_| Err("no host".into())).unwrap();
        assert!(client.has_flow());
        // About 24 MB as fast as it can be written.
        let flood = "yes 0123456789012345678901234567890123456789012345678901234567890 | head -c 24000000; echo flood-$((40+2))\r";
        let run = |key: &str, flow: bool| {
            let (output, _) = collect(&client, key);
            client.request(json!({ "op": "spawn", "key": key, "cwd": "/tmp", "cols": 80, "rows": 24, "flow": flow })).unwrap();
            client.request(json!({ "op": "write", "key": key, "data": flood })).unwrap();
            output
        };
        // Older app: it never acknowledges, so it is never made to wait.
        let output = run("test-terminal-0005", false);
        wait_until("an unthrottled flood", || lock(&output).contains("flood-42"));
        // A view that has shown nothing yet is not buried.
        let key = "test-terminal-0006";
        let output = run(key, true);
        wait_until("the first output", || lock(&output).len() > 1_000_000);
        std::thread::sleep(Duration::from_millis(400));
        let held = lock(&output).len();
        assert!(held < 6_000_000, "{held} bytes were pushed at a view that acknowledged none");
        // Once it says it has caught up, the rest arrives.
        let mut told = 0;
        for _ in 0..2000 {
            let seen = lock(&output).len();
            client.acknowledge(key, seen - told);
            told = seen;
            if lock(&output).contains("flood-42") { break }
            std::thread::sleep(Duration::from_millis(5));
        }
        assert!(lock(&output).contains("flood-42"));
        for key in ["test-terminal-0005", key] {
            client.request(json!({ "op": "kill", "key": key })).unwrap();
        }
        let _ = std::fs::remove_file(socket);
    }

    #[test]
    fn an_app_that_stops_reading_blocks_no_other_app_or_terminal() {
        let host = Arc::new(Host { terminals: Mutex::new(HashMap::new()), clients: AtomicUsize::new(0), idle_since: Mutex::new(Instant::now()) });
        let (mut frozen, served) = UnixStream::pair().unwrap();
        let serving = host.clone();
        std::thread::spawn(move || serve_client(serving, served, 1));
        let (key, other) = ("test-terminal-0007", "test-terminal-0008");
        for (id, key) in [(1, key), (2, other)] {
            writeln!(frozen, "{}", json!({ "id": id, "op": "spawn", "key": key, "cwd": "/tmp", "cols": 80, "rows": 24 })).unwrap();
        }
        writeln!(frozen, "{}", json!({ "id": 3, "op": "write", "key": key, "data": "yes 0123456789012345678901234567890123456789 | head -c 6000000; echo over-$((40+2))\r" })).unwrap();
        wait_until("a full queue", || {
            lock(&host.terminals).get(key).is_some_and(|terminal| lock(&terminal.output).subscriber.as_ref().is_some_and(|(_, link)| lock(&link.waiting).bytes > CLIENT_QUEUE_BYTES))
        });
        // A second window takes both over at once, and the paused program goes on.
        let (mine, served) = UnixStream::pair().unwrap();
        let serving = host.clone();
        std::thread::spawn(move || serve_client(serving, served, 2));
        let mut lines = BufReader::new(mine.try_clone().unwrap()).lines();
        let mut mine = mine;
        let asked = Instant::now();
        for (id, key) in [(1, key), (2, other)] {
            writeln!(mine, "{}", json!({ "id": id, "op": "attach", "key": key })).unwrap();
        }
        let mut answered = 0;
        while answered < 2 {
            let line: Value = serde_json::from_str(&lines.next().unwrap().unwrap()).unwrap();
            if line.get("ok") == Some(&json!(true)) { answered += 1 }
        }
        assert!(asked.elapsed() < Duration::from_secs(3), "took {:?}", asked.elapsed());
        let mut rest = String::new();
        while !rest.contains("over-42") {
            let line: Value = serde_json::from_str(&lines.next().unwrap().unwrap()).unwrap();
            rest = rest.split_off(rest.len().saturating_sub(200).min(rest.len())) + line["data"].as_str().unwrap_or("");
        }
        for key in [key, other] {
            writeln!(mine, "{}", json!({ "id": 9, "op": "kill", "key": key })).unwrap();
        }
        drop(frozen);
    }

    #[test]
    fn a_host_that_has_gone_is_noticed_and_only_one_owns_a_socket() {
        let socket = PathBuf::from(format!("/tmp/bs-host-own-{}.sock", std::process::id()));
        let first = own_socket(&socket, Duration::ZERO);
        assert!(first.is_some());
        assert!(own_socket(&socket, Duration::ZERO).is_none());
        drop(first);
        assert!(own_socket(&socket, Duration::from_secs(1)).is_some());
        let _ = std::fs::remove_file(socket.with_extension("lock"));

        let listener = UnixListener::bind(&socket).unwrap();
        let client = HostClient::connect(&socket).unwrap();
        drop(listener.accept().unwrap());
        wait_until("the end to be noticed", || client.gone.load(Ordering::SeqCst));
        let asked = Instant::now();
        assert!(client.request(json!({ "op": "alive" })).unwrap_err().starts_with(UNREACHABLE));
        assert!(asked.elapsed() < Duration::from_secs(1));
        let _ = std::fs::remove_file(socket);
    }

    #[test]
    fn a_second_attach_takes_the_terminal_and_tells_the_first() {
        let socket = test_host("taken");
        let key = "test-terminal-0002";
        let first = connect_or_start(&socket, |_| Err("no host".into())).unwrap();
        let (_, first_ended) = collect(&first, key);
        first.request(json!({ "op": "spawn", "key": key, "cwd": "/tmp", "cols": 80, "rows": 24 })).unwrap();
        let second = connect_or_start(&socket, |_| Err("no host".into())).unwrap();
        let (output, _) = collect(&second, key);
        second.request(json!({ "op": "attach", "key": key })).unwrap();
        wait_until("taken event", || lock(&first_ended).contains(&"taken"));
        second.request(json!({ "op": "write", "key": key, "data": "echo only-second\r" })).unwrap();
        wait_until("second sees output", || lock(&output).contains("only-second"));
        second.request(json!({ "op": "kill", "key": key })).unwrap();
        let _ = std::fs::remove_file(socket);
    }

    #[test]
    fn connecting_starts_a_host_only_when_none_answers() {
        let socket = PathBuf::from(format!("/tmp/bs-pty-host-start-{}.sock", std::process::id()));
        let _ = std::fs::remove_file(&socket);
        let started = Arc::new(AtomicUsize::new(0));
        let counter = started.clone();
        let start = move |socket: &Path| {
            counter.fetch_add(1, Ordering::SeqCst);
            let listener = UnixListener::bind(socket).map_err(|error| error.to_string())?;
            let host = Arc::new(Host { terminals: Mutex::new(HashMap::new()), clients: AtomicUsize::new(0), idle_since: Mutex::new(Instant::now()) });
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    let host = host.clone();
                    std::thread::spawn(move || serve_client(host, stream, 1));
                }
            });
            Ok(())
        };
        connect_or_start(&socket, &start).unwrap();
        connect_or_start(&socket, &start).unwrap();
        assert_eq!(started.load(Ordering::SeqCst), 1);
        assert!(socket_path(Path::new("/short")).starts_with("/short"));
        assert!(socket_path(Path::new(&format!("/{}", "x".repeat(120)))).to_string_lossy().starts_with("/tmp/beads-station-"));
        let _ = std::fs::remove_file(socket);
    }
}
