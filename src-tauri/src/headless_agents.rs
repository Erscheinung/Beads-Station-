//! Read-only observation of headless child agents spawned beneath a terminal pane.
//!
//! When an agent (or shell) in a pane launches another agent headlessly — e.g.
//! `codex exec ...`, `claude -p ...`, `claude --output-format stream-json ...`,
//! `agy -p ...`, or `gemini -p ...` — this module detects the child process in
//! the PTY's process tree, finds its active JSONL rollout/session or piped live
//! log file (such as `/tmp/opus-live.log`), and streams bounded formatted events
//! for a read-only split viewer. Nothing here ever starts a process or model turn.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use crate::pty::{pty_leader_pid, ProcessRow};
use crate::transcripts::{codex_id, codex_rollouts, homes, modified_ms, read_window};

/// Max bytes read per incremental tail poll.
const MAX_TAIL_BYTES: u64 = 256 * 1024;
/// Max characters per formatted event payload.
const MAX_EVENT_CHARS: usize = 4000;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessAgentInfo {
    pub pid: u32,
    pub provider: String,
    pub cwd: Option<String>,
    pub command_summary: String,
    pub log_path: Option<String>,
    pub session_id: Option<String>,
    /// Process start time (ms since epoch), used to tell a run from a reused pid
    /// and to pick only transcripts the run itself created.
    pub started_at_ms: Option<u64>,
    /// Full command line (clipped), shown when no log can be read.
    pub command_line: String,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessEvent {
    /// "text" | "thinking" | "tool" | "tool_result" | "result" | "ansi" | "status" | "usage"
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    /// Pairs a `tool` event with its later `tool_result`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_id: Option<String>,
    /// Pretty tool input (clipped), shown when a tool pill is expanded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    /// File edit as `-old` / `+new` lines (or a patch), drawn as a small coloured diff.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diff: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_error: Option<bool>,
    /// Token use and cost exactly as the agent reported them (Claude's result
    /// line, Codex's token_count / turn.completed). Absent when not reported:
    /// nothing is estimated.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<HeadlessUsage>,
}

/// Reported usage. Every field is optional because providers report different subsets.
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessUsage {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_read_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_write_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cost_usd: Option<f64>,
    /// True when the numbers are a running total for the whole run (Codex), so the newest replaces earlier ones.
    pub cumulative: bool,
}

impl HeadlessUsage {
    fn is_empty(&self) -> bool {
        self.input_tokens.is_none() && self.output_tokens.is_none() && self.cache_read_tokens.is_none() && self.cache_write_tokens.is_none() && self.cost_usd.is_none()
    }
}

/// Claude: `usage` and `total_cost_usd` on a `result` line.
fn claude_usage(v: &Value) -> Option<HeadlessUsage> {
    let u = v.get("usage");
    let n = |key: &str| u.and_then(|u| u.get(key)).and_then(Value::as_u64);
    let usage = HeadlessUsage {
        input_tokens: n("input_tokens"),
        output_tokens: n("output_tokens"),
        cache_read_tokens: n("cache_read_input_tokens"),
        cache_write_tokens: n("cache_creation_input_tokens"),
        cost_usd: v.get("total_cost_usd").or_else(|| v.get("cost_usd")).and_then(Value::as_f64),
        cumulative: true,
    };
    (!usage.is_empty()).then_some(usage)
}

/// Codex: `{input_tokens, cached_input_tokens, output_tokens}`, from a rollout's
/// `token_count` (total so far) or `codex exec --json`'s `turn.completed`.
fn codex_usage(u: Option<&Value>, cumulative: bool) -> Option<HeadlessUsage> {
    let u = u?;
    let n = |key: &str| u.get(key).and_then(Value::as_u64);
    let usage = HeadlessUsage {
        input_tokens: n("input_tokens"),
        output_tokens: n("output_tokens"),
        cache_read_tokens: n("cached_input_tokens"),
        cache_write_tokens: None,
        cost_usd: None,
        cumulative,
    };
    (!usage.is_empty()).then_some(usage)
}

impl HeadlessEvent {
    fn new(kind: &str, label: Option<&str>, text: String, at: Option<String>) -> Self {
        Self { kind: kind.into(), label: label.map(str::to_string), text, at, ..Default::default() }
    }
}

/// What can be said about a run's process when it writes no readable log.
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessActivity {
    /// Accumulated CPU time in ms; the page compares successive reads.
    pub cpu_ms: u64,
    pub zombie: bool,
    pub children: Vec<HeadlessChild>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessChild {
    pub pid: u32,
    pub name: String,
    pub command: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessTailChunk {
    pub alive: bool,
    pub offset: u64,
    pub events: Vec<HeadlessEvent>,
    pub log_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub activity: Option<HeadlessActivity>,
}

fn bin_name(arg: &str) -> &str {
    arg.rsplit(['/', '\\']).next().unwrap_or(arg)
}

fn clip(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Recognize a headless (non-interactive) agent invocation in `argv`.
/// Returns `(provider, short_summary)`.
pub(crate) fn classify_headless_argv(argv: &[String]) -> Option<(&'static str, String)> {
    if argv.is_empty() {
        return None;
    }
    // Check program (or script under node/env/sh) in first 2 args.
    let mut provider: Option<&'static str> = None;
    let mut start_idx = 0usize;
    for (idx, arg) in argv.iter().take(2).enumerate() {
        let name = bin_name(arg);
        if name == "claude" || arg.contains("/claude-code/") {
            provider = Some("claude");
            start_idx = idx + 1;
            break;
        }
        if name == "codex" || name.starts_with("codex-") || name == "codex.js" {
            // Skip codex internal daemon / helper processes.
            if argv.iter().any(|a| a == "app-server" || a == "--managed-daemon" || a == "pid-update-loop") || name.contains("code-mode-host") {
                return None;
            }
            provider = Some("codex");
            start_idx = idx + 1;
            break;
        }
        if name == "agy" || name == "gemini" || arg.contains("/gemini-cli/") {
            provider = Some("gemini");
            start_idx = idx + 1;
            break;
        }
    }
    let provider = provider?;
    let rest = &argv[start_idx..];
    let is_headless = match provider {
        "codex" => rest.iter().any(|a| a == "exec" || a == "e"),
        "claude" => rest.iter().any(|a| {
            a == "-p"
                || a == "--print"
                || a.starts_with("--output-format")
                || a == "stream-json"
        }),
        "gemini" => rest.iter().any(|a| {
            a == "-p"
                || a == "--print"
                || a == "--prompt"
                || a.starts_with("--prompt=")
        }),
        _ => false,
    };
    if !is_headless {
        return None;
    }
    let summary_parts: Vec<String> = argv
        .iter()
        .enumerate()
        .take(6)
        .map(|(i, a)| if i == 0 { bin_name(a).to_string() } else { a.clone() })
        .collect();
    Some((provider, clip(&summary_parts.join(" "), 80)))
}

/// Walk descendants strictly below `leader` (plus `leader` itself ONLY if it is
/// directly a headless run) and return every headless agent process.
pub(crate) fn find_headless_descendants(leader: u32, rows: &[ProcessRow]) -> Vec<(u32, &'static str, String)> {
    let mut out = Vec::new();
    let mut visited = HashSet::new();
    let mut frontier = vec![leader];
    for _depth in 0..12 {
        if frontier.is_empty() {
            break;
        }
        for &pid in &frontier {
            if !visited.insert(pid) {
                continue;
            }
            if let Some(row) = rows.iter().find(|r| r.pid == pid) {
                if let Some((provider, summary)) = classify_headless_argv(&row.argv) {
                    out.push((pid, provider, summary));
                    // Don't recurse into a headless agent's own wrapper sub-process for the same provider.
                    continue;
                }
            }
        }
        let mut next: Vec<u32> = rows
            .iter()
            .filter(|r| r.parent.is_some_and(|p| frontier.contains(&p)) && !visited.contains(&r.pid))
            .map(|r| r.pid)
            .collect();
        next.sort_unstable();
        frontier = next;
    }
    out
}

/// Extract an open session JSONL or live `.log` file from `lsof -Fn` output.
pub(crate) fn pick_log_from_lsof(output: &str) -> (Option<String>, Option<String>) {
    let mut jsonl: Option<(String, Option<String>)> = None;
    let mut live_log: Option<String> = None;
    for line in output.lines() {
        let Some(path) = line.strip_prefix('n') else { continue };
        if !path.starts_with('/') {
            continue;
        }
        if path.ends_with(".jsonl")
            && (path.contains("/.claude/projects/")
                || path.contains("/.codex/sessions/")
                || path.contains("/.gemini/antigravity-cli/brain/"))
        {
            let sid = codex_id(Path::new(path)).or_else(|| {
                let stem = Path::new(path).file_stem()?.to_str()?;
                (stem.len() == 36).then(|| stem.to_string())
            });
            jsonl = Some((path.to_string(), sid));
        } else if path.ends_with(".log")
            && (path.starts_with("/tmp/") || path.starts_with("/private/tmp/") || path.contains("/scratch/"))
        {
            live_log = Some(path.to_string());
        }
    }
    // Prefer an explicit live formatted log (e.g. /tmp/opus-live.log) when piped via tee,
    // otherwise the active JSONL transcript/rollout file.
    if let Some(log) = live_log {
        let sid = jsonl.and_then(|(_, s)| s);
        return (Some(log), sid);
    }
    if let Some((path, sid)) = jsonl {
        return (Some(path), sid);
    }
    (None, None)
}

#[cfg(unix)]
fn discover_log_for_pid(pid: u32, sibling_pids: &[u32]) -> (Option<String>, Option<String>) {
    let mut pids = vec![pid.to_string()];
    for s in sibling_pids.iter().take(12) {
        if *s != pid {
            pids.push(s.to_string());
        }
    }
    let joined = pids.join(",");
    let Ok(output) = std::process::Command::new("/usr/sbin/lsof")
        .args(["-p", &joined, "-Fn"])
        .stderr(std::process::Stdio::null())
        .output()
    else {
        return (None, None);
    };
    pick_log_from_lsof(&String::from_utf8_lossy(&output.stdout))
}

#[cfg(not(unix))]
fn discover_log_for_pid(_pid: u32, _sibling_pids: &[u32]) -> (Option<String>, Option<String>) {
    (None, None)
}

/// Creation time of a file (falls back to its modification time).
fn born_ms(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.created())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or_else(|| modified_ms(path))
}

/// Antigravity / Gemini keeps each conversation at
/// `<brain>/<id>/.system_generated/logs/transcript.jsonl`. A `-p` run creates a new
/// conversation folder, so the newest transcript born at or after the process start
/// is that run's. The language server (not the CLI process) owns the file handle,
/// which is why `lsof` on the CLI's own pid tree never finds it.
pub(crate) fn recent_gemini_transcript(brain: &Path, since_ms: u64) -> (Option<String>, Option<String>) {
    let mut best: Option<(u64, PathBuf, String)> = None;
    for entry in fs::read_dir(brain).ok().into_iter().flatten().flatten() {
        let file = entry.path().join(".system_generated/logs/transcript.jsonl");
        if !file.is_file() {
            continue;
        }
        let born = born_ms(&entry.path());
        if born < since_ms {
            continue;
        }
        let id = entry.file_name().to_string_lossy().into_owned();
        if best.as_ref().is_none_or(|(b, _, _)| born > *b) {
            best = Some((born, file, id));
        }
    }
    match best {
        Some((_, file, id)) => (Some(file.to_string_lossy().into_owned()), Some(id)),
        None => (None, None),
    }
}

/// Fallback when a headless run writes through a daemon: find a rollout/session
/// file modified recently. With `since_ms` (the process start) only files the run
/// itself created count, so an interactive parent agent in the same folder is
/// never mistaken for its own headless child.
fn recent_session_for_cwd(provider: &str, cwd: &str, since_ms: Option<u64>) -> (Option<String>, Option<String>) {
    let Ok((claude_home, codex_home)) = homes() else { return (None, None) };
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let cutoff = match since_ms {
        Some(start) => start.saturating_sub(3_000),
        None => now_ms.saturating_sub(120_000),
    };
    let fresh = |p: &Path, m: u64| m >= cutoff && (since_ms.is_none() || born_ms(p) >= cutoff);
    if provider == "gemini" {
        let Some(brain) = crate::transcripts::antigravity_brain_dir() else { return (None, None) };
        return recent_gemini_transcript(&brain, cutoff);
    }
    if provider == "codex" {
        let needle = format!("\"cwd\":{}", Value::String(cwd.to_string()));
        for (path, m) in codex_rollouts(&codex_home).into_iter().take(12) {
            if !fresh(&path, m) {
                continue;
            }
            if let Ok((head, _)) = read_window(&path, 256 * 1024, false) {
                if head.contains(&needle) {
                    return (Some(path.to_string_lossy().into_owned()), codex_id(&path));
                }
            }
        }
    } else if provider == "claude" {
        let slug: String = cwd
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        let dir = claude_home.join("projects").join(slug);
        let mut files: Vec<(PathBuf, u64)> = fs::read_dir(dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "jsonl"))
            .map(|p| {
                let m = modified_ms(&p);
                (p, m)
            })
            .filter(|(p, m)| fresh(p, *m))
            .collect();
        files.sort_by(|a, b| b.1.cmp(&a.1));
        if let Some((path, _)) = files.first() {
            let sid = path.file_stem().and_then(|s| s.to_str()).map(str::to_string);
            return (Some(path.to_string_lossy().into_owned()), sid);
        }
    }
    (None, None)
}

/// Only allow tailing verified log/session locations — never arbitrary files.
pub(crate) fn is_allowed_tail_path(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    if raw.contains("..") {
        return false;
    }
    if raw.ends_with(".log") && (raw.starts_with("/tmp/") || raw.starts_with("/private/tmp/")) {
        return true;
    }
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        let home = PathBuf::from(home);
        for sub in [
            home.join(".claude").join("projects"),
            home.join(".codex").join("sessions"),
            home.join(".gemini").join("antigravity-cli").join("brain"),
        ] {
            if path.starts_with(&sub) && raw.ends_with(".jsonl") {
                return true;
            }
        }
    }
    false
}

/// Parse a chunk of JSONL (Claude stream-json / session, Codex rollout, Antigravity
/// transcript) or formatted live log lines into clean display events.
pub(crate) fn parse_headless_chunk(raw: &str, _provider: &str) -> Vec<HeadlessEvent> {
    let mut events = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with('{') {
            if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                parse_json_event(&v, &mut events);
                continue;
            }
        }
        events.push(HeadlessEvent::new("ansi", None, clip(line, MAX_EVENT_CHARS), None));
    }
    events
}

/// `-old` / `+new` lines for an edit tool input (Claude Edit/MultiEdit/Write, Antigravity edits).
fn edit_diff(name: &str, input: Option<&Value>) -> Option<String> {
    let obj = input?.as_object()?;
    let old = obj.get("old_string").or_else(|| obj.get("old_str")).and_then(Value::as_str);
    let new = obj.get("new_string").or_else(|| obj.get("new_str")).and_then(Value::as_str);
    let mut out = String::new();
    let mut add = |prefix: char, text: &str| {
        for line in text.lines().take(24) {
            out.push(prefix);
            out.push_str(line);
            out.push('\n');
        }
    };
    match (old, new) {
        (Some(o), Some(n)) => {
            add('-', o);
            add('+', n);
        }
        (None, Some(n)) => add('+', n),
        _ => {
            if name == "Write" || name == "write_file" {
                if let Some(c) = obj.get("content").and_then(Value::as_str) {
                    add('+', c);
                }
            }
        }
    }
    let out = out.trim_end().to_string();
    (!out.is_empty()).then(|| clip(&out, 1600))
}

fn pretty_input(input: Option<&Value>) -> Option<String> {
    let v = input?;
    if v.is_null() {
        return None;
    }
    let text = serde_json::to_string_pretty(v).ok()?;
    Some(clip(&text, 1600))
}

fn tool_event(name: &str, input: Option<&Value>, id: Option<&str>, at: Option<String>) -> HeadlessEvent {
    let mut ev = HeadlessEvent::new("tool", Some(name), summarize_tool_input(input), at);
    ev.tool_id = id.map(str::to_string);
    ev.input = pretty_input(input);
    ev.diff = edit_diff(name, input);
    ev
}

/// Text of a Claude `tool_result` content (a string or an array of text blocks).
fn tool_result_text(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|i| i.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// Exit code from Codex shell output (`{"output":..,"metadata":{"exit_code":N}}` or
/// "Process exited with code N" / "Exit code: N" in plain text).
fn codex_exit_code(output: &str) -> (String, Option<i64>) {
    if let Ok(v) = serde_json::from_str::<Value>(output) {
        let code = v.get("metadata").and_then(|m| m.get("exit_code")).and_then(Value::as_i64);
        if let Some(text) = v.get("output").and_then(Value::as_str) {
            return (text.to_string(), code);
        }
    }
    for line in output.lines().take(6) {
        let lower = line.to_ascii_lowercase();
        for key in ["process exited with code ", "exit code: "] {
            if let Some(rest) = lower.strip_prefix(key) {
                if let Ok(n) = rest.trim().parse::<i64>() {
                    return (output.to_string(), Some(n));
                }
            }
        }
    }
    (output.to_string(), None)
}

fn strip_user_request(content: &str) -> String {
    let inner = content
        .split("<USER_REQUEST>")
        .nth(1)
        .and_then(|rest| rest.split("</USER_REQUEST>").next())
        .unwrap_or(content);
    inner.trim().to_string()
}

fn parse_json_event(v: &Value, out: &mut Vec<HeadlessEvent>) {
    let at = v.get("timestamp").or_else(|| v.get("created_at")).and_then(Value::as_str).map(str::to_string);
    let kind = v.get("type").and_then(Value::as_str).unwrap_or_default();

    // 1. Claude stream-json / session JSONL
    if kind == "assistant" {
        if let Some(blocks) = v.get("message").and_then(|m| m.get("content")).and_then(Value::as_array) {
            for b in blocks {
                match b.get("type").and_then(Value::as_str) {
                    Some("text") => {
                        if let Some(t) = b.get("text").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                            out.push(HeadlessEvent::new("text", None, clip(t, MAX_EVENT_CHARS), at.clone()));
                        }
                    }
                    Some("thinking") => {
                        if let Some(t) = b.get("thinking").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                            out.push(HeadlessEvent::new("thinking", Some("Thinking"), clip(t, 600), at.clone()));
                        }
                    }
                    Some("tool_use") => {
                        let name = b.get("name").and_then(Value::as_str).unwrap_or("tool");
                        let id = b.get("id").and_then(Value::as_str);
                        out.push(tool_event(name, b.get("input"), id, at.clone()));
                    }
                    _ => {}
                }
            }
        }
        return;
    }
    if kind == "user" {
        if let Some(blocks) = v.get("message").and_then(|m| m.get("content")).and_then(Value::as_array) {
            for b in blocks.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("tool_result")) {
                let mut ev = HeadlessEvent::new("tool_result", None, clip(&tool_result_text(b.get("content")), 1600), at.clone());
                ev.tool_id = b.get("tool_use_id").and_then(Value::as_str).map(str::to_string);
                ev.is_error = b.get("is_error").and_then(Value::as_bool);
                out.push(ev);
            }
        }
        return;
    }
    if kind == "result" {
        let usage = claude_usage(v);
        if let Some(t) = v.get("result").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            let mut ev = HeadlessEvent::new("result", Some("Result"), clip(t, MAX_EVENT_CHARS), at);
            ev.is_error = v.get("is_error").and_then(Value::as_bool);
            ev.usage = usage;
            out.push(ev);
        } else if let Some(usage) = usage {
            let mut ev = HeadlessEvent::new("usage", None, String::new(), at);
            ev.usage = Some(usage);
            out.push(ev);
        }
        return;
    }
    // Codex `exec --json`: per-turn usage.
    if kind == "turn.completed" {
        if let Some(usage) = codex_usage(v.get("usage"), false) {
            let mut ev = HeadlessEvent::new("usage", None, String::new(), at);
            ev.usage = Some(usage);
            out.push(ev);
        }
        return;
    }
    // Codex rollout: running totals.
    if kind == "event_msg" && v.get("payload").and_then(|p| p.get("type")).and_then(Value::as_str) == Some("token_count") {
        let total = v.get("payload").and_then(|p| p.get("info")).and_then(|i| i.get("total_token_usage"));
        if let Some(usage) = codex_usage(total, true) {
            let mut ev = HeadlessEvent::new("usage", None, String::new(), at);
            ev.usage = Some(usage);
            out.push(ev);
        }
        return;
    }

    // 2. Codex rollout JSONL (`response_item` / `event_msg`)
    if kind == "response_item" {
        let Some(payload) = v.get("payload") else { return };
        match payload.get("type").and_then(Value::as_str) {
            Some("message") if payload.get("role").and_then(Value::as_str) == Some("assistant") => {
                for item in payload.get("content").and_then(Value::as_array).into_iter().flatten() {
                    if let Some(t) = item.get("text").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                        out.push(HeadlessEvent::new("text", None, clip(t, MAX_EVENT_CHARS), at.clone()));
                    }
                }
            }
            Some("function_call" | "custom_tool_call") => {
                let name = payload.get("name").and_then(Value::as_str).unwrap_or("tool");
                let call_id = payload.get("call_id").and_then(Value::as_str);
                let raw_input = payload.get("input").and_then(Value::as_str);
                let args = payload
                    .get("arguments")
                    .and_then(Value::as_str)
                    .and_then(|s| serde_json::from_str::<Value>(s).ok());
                let text = raw_input
                    .map(|s| clip(s.lines().next().unwrap_or(""), 300))
                    .or_else(|| args.as_ref().map(|val| summarize_tool_input(Some(val))))
                    .unwrap_or_default();
                let mut ev = HeadlessEvent::new("tool", Some(name), text, at);
                ev.tool_id = call_id.map(str::to_string);
                ev.input = raw_input.map(|s| clip(s, 1600)).or_else(|| pretty_input(args.as_ref()));
                // apply_patch carries its own diff.
                if name == "apply_patch" || raw_input.is_some_and(|s| s.contains("*** Begin Patch")) {
                    ev.diff = raw_input.map(|s| clip(s, 1600));
                }
                out.push(ev);
            }
            Some("function_call_output" | "custom_tool_call_output") => {
                let raw = payload.get("output").and_then(Value::as_str).unwrap_or_default();
                let (text, code) = codex_exit_code(raw);
                let mut ev = HeadlessEvent::new("tool_result", None, clip(&text, 1600), at);
                ev.tool_id = payload.get("call_id").and_then(Value::as_str).map(str::to_string);
                ev.exit_code = code;
                ev.is_error = code.map(|c| c != 0);
                out.push(ev);
            }
            Some("reasoning") => {
                let summary = payload
                    .get("summary")
                    .and_then(Value::as_array)
                    .and_then(|arr| arr.iter().find_map(|x| x.get("text").and_then(Value::as_str)))
                    .unwrap_or("Reasoning…");
                out.push(HeadlessEvent::new("thinking", Some("Reasoning"), clip(summary, 600), at));
            }
            _ => {}
        }
        return;
    }

    // 3. Antigravity transcript JSONL (`USER_INPUT`, `PLANNER_RESPONSE`)
    if kind == "USER_INPUT" {
        if let Some(c) = v.get("content").and_then(Value::as_str).map(strip_user_request).filter(|s| !s.is_empty()) {
            out.push(HeadlessEvent::new("status", Some("Prompt"), clip(&c, 600), at));
        }
        return;
    }
    if kind == "PLANNER_RESPONSE" {
        if let Some(thinking) = v.get("thinking").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            out.push(HeadlessEvent::new("thinking", Some("Thinking"), clip(thinking, 600), at.clone()));
        }
        if let Some(text) = v.get("content").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            out.push(HeadlessEvent::new("text", None, clip(text, MAX_EVENT_CHARS), at.clone()));
        }
        for call in v.get("tool_calls").and_then(Value::as_array).into_iter().flatten() {
            let name = call.get("name").and_then(Value::as_str).unwrap_or("tool");
            out.push(tool_event(name, call.get("args"), None, at.clone()));
        }
    }
}

fn summarize_tool_input(input: Option<&Value>) -> String {
    let Some(obj) = input.and_then(Value::as_object) else { return String::new() };
    for key in ["command", "CommandLine", "file_path", "Path", "path", "pattern", "query", "description", "toolSummary"] {
        if let Some(val) = obj.get(key).and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            return clip(val, 260);
        }
    }
    clip(&Value::Object(obj.clone()).to_string(), 200)
}

/// List headless child agents currently running beneath a live PTY.
#[tauri::command]
pub async fn headless_agents_for_pty(id: u32) -> Result<Vec<HeadlessAgentInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
        let Some(leader) = pty_leader_pid(id) else {
            return Ok(Vec::new());
        };
        struct MatchMeta {
            pid: u32,
            provider: &'static str,
            command_summary: String,
            cwd: Option<String>,
            started_at_ms: Option<u64>,
            command_line: String,
            siblings: Vec<u32>,
        }
        let matches: Vec<MatchMeta> = crate::proc_scan::with_all_processes(false, false, |system| {
            let rows: Vec<ProcessRow> = system
                .processes()
                .iter()
                .map(|(pid, proc)| ProcessRow {
                    pid: pid.as_u32(),
                    parent: proc.parent().map(|p| p.as_u32()),
                    argv: proc.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect(),
                })
                .collect();
            let found = find_headless_descendants(leader, &rows);
            // Working folders cost a syscall per process: read them only for the few matches.
            if !found.is_empty() {
                let pids: Vec<Pid> = found.iter().map(|(pid, _, _)| Pid::from_u32(*pid)).collect();
                system.refresh_processes_specifics(ProcessesToUpdate::Some(&pids), false, ProcessRefreshKind::nothing().with_cwd(UpdateKind::Always));
            }
            found
                .into_iter()
                .map(|(pid, provider, command_summary)| {
                    let parent = rows.iter().find(|r| r.pid == pid).and_then(|r| r.parent);
                    let siblings: Vec<u32> = parent
                        .map(|pp| rows.iter().filter(|r| r.parent == Some(pp)).map(|r| r.pid).collect())
                        .unwrap_or_default();
                    let proc = system.process(Pid::from_u32(pid));
                    let cwd = proc.and_then(|p| p.cwd()).map(|c| c.to_string_lossy().into_owned());
                    let started_at_ms = proc.map(|p| p.start_time().saturating_mul(1000)).filter(|ms| *ms > 0);
                    let command_line = rows
                        .iter()
                        .find(|r| r.pid == pid)
                        .map(|r| clip(&r.argv.join(" "), 2000))
                        .unwrap_or_default();
                    MatchMeta { pid, provider, command_summary, cwd, started_at_ms, command_line, siblings }
                })
                .collect()
        });
        let mut out = Vec::new();
        for item in matches {
            let (mut log_path, mut session_id) = discover_log_for_pid(item.pid, &item.siblings);
            if log_path.is_none() {
                let folder = item.cwd.clone().unwrap_or_default();
                let (fallback_path, fallback_sid) = recent_session_for_cwd(item.provider, &folder, item.started_at_ms);
                log_path = fallback_path;
                session_id = session_id.or(fallback_sid);
            }
            out.push(HeadlessAgentInfo {
                pid: item.pid,
                provider: item.provider.to_string(),
                cwd: item.cwd,
                command_summary: item.command_summary,
                log_path,
                session_id,
                started_at_ms: item.started_at_ms,
                command_line: item.command_line,
            });
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Whether a process that was seen at `started_at_ms` is still the same, running process.
pub(crate) fn same_live_process(zombie: bool, proc_start_secs: u64, started_at_ms: Option<u64>) -> bool {
    if zombie {
        return false;
    }
    match started_at_ms {
        // `start_time` has one-second resolution; a reused pid starts later than that.
        Some(ms) => proc_start_secs.abs_diff(ms / 1000) <= 1,
        None => true,
    }
}

/// Incrementally tail a headless agent's live log or session JSONL file.
/// `want_activity` also reports process facts for runs that write no readable log.
#[tauri::command]
pub async fn headless_agent_tail(
    pid: u32,
    log_path: Option<String>,
    provider: String,
    cwd: Option<String>,
    offset: u64,
    started_at_ms: Option<u64>,
    want_activity: Option<bool>,
) -> Result<HeadlessTailChunk, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use sysinfo::{Pid, ProcessRefreshKind, ProcessStatus, ProcessesToUpdate};
        let p = Pid::from_u32(pid);
        let want_activity = want_activity.unwrap_or(false);
        let (alive, activity) = if want_activity {
            crate::proc_scan::with_all_processes(false, true, |system| {
                // Keep the watched process's own alive/cpu status fresh even between 2 s full scans.
                system.refresh_processes_specifics(ProcessesToUpdate::Some(&[p]), true, ProcessRefreshKind::nothing().with_cpu());
                match system.process(p) {
                    Some(proc) => {
                        let zombie = matches!(proc.status(), ProcessStatus::Zombie | ProcessStatus::Dead);
                        let alive = same_live_process(zombie, proc.start_time(), started_at_ms);
                        let activity = alive.then(|| HeadlessActivity {
                            cpu_ms: proc.accumulated_cpu_time(),
                            zombie,
                            children: system
                                .processes()
                                .values()
                                .filter(|c| c.parent() == Some(p))
                                .take(8)
                                .map(|c| HeadlessChild {
                                    pid: c.pid().as_u32(),
                                    name: c.name().to_string_lossy().into_owned(),
                                    command: clip(&c.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" "), 160),
                                })
                                .collect(),
                        });
                        (alive, activity)
                    }
                    None => (false, None),
                }
            })
        } else {
            crate::proc_scan::with_some_processes(&[pid], ProcessRefreshKind::nothing(), |system| {
                let alive = system.process(p).is_some_and(|proc| {
                    let zombie = matches!(proc.status(), ProcessStatus::Zombie | ProcessStatus::Dead);
                    same_live_process(zombie, proc.start_time(), started_at_ms)
                });
                (alive, None)
            })
        };

        let mut resolved = log_path;
        if resolved.is_none() {
            let folder = cwd.clone().unwrap_or_default();
            if !folder.is_empty() || provider == "gemini" {
                resolved = recent_session_for_cwd(&provider, &folder, started_at_ms).0;
            }
        }
        let chunk = |offset: u64, events: Vec<HeadlessEvent>, log_path: Option<String>| HeadlessTailChunk {
            alive,
            offset,
            events,
            log_path,
            activity: activity.clone(),
        };
        let Some(path_str) = resolved.clone() else {
            return Ok(chunk(offset, Vec::new(), None));
        };
        let path = Path::new(&path_str);
        if !is_allowed_tail_path(path) {
            return Err("Log path is outside allowed agent directories".into());
        }
        let Ok(mut file) = File::open(path) else {
            return Ok(chunk(offset, Vec::new(), resolved));
        };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        // If truncated/recreated (e.g. `: > /tmp/opus-live.log`), start from 0.
        let mut start = if offset > len { 0 } else { offset };
        if start == 0 && len > MAX_TAIL_BYTES {
            start = len - MAX_TAIL_BYTES;
        }
        if start >= len {
            return Ok(chunk(len, Vec::new(), resolved));
        }
        file.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
        let to_read = (len - start).min(MAX_TAIL_BYTES);
        let mut buf = Vec::with_capacity(to_read as usize);
        file.take(to_read).read_to_end(&mut buf).map_err(|e| e.to_string())?;
        // Stop at the last newline so partial JSONL lines are parsed cleanly on the next poll.
        let consumed = if let Some(pos) = buf.iter().rposition(|&b| b == b'\n') {
            pos + 1
        } else if !alive {
            buf.len()
        } else {
            0
        };
        let raw = String::from_utf8_lossy(&buf[..consumed]);
        let events = parse_headless_chunk(&raw, &provider);
        Ok(chunk(start + consumed as u64, events, resolved))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reported_usage_passes_through_and_nothing_is_invented() {
        let mut out = Vec::new();
        let claude: Value = serde_json::from_str(r#"{"type":"result","result":"done","is_error":false,"total_cost_usd":0.0123,"usage":{"input_tokens":120,"output_tokens":45,"cache_read_input_tokens":900,"cache_creation_input_tokens":30}}"#).unwrap();
        parse_json_event(&claude, &mut out);
        let usage = out[0].usage.clone().unwrap();
        assert_eq!((usage.input_tokens, usage.output_tokens, usage.cache_read_tokens, usage.cache_write_tokens), (Some(120), Some(45), Some(900), Some(30)));
        assert_eq!(usage.cost_usd, Some(0.0123));

        out.clear();
        let codex: Value = serde_json::from_str(r#"{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":5000,"cached_input_tokens":4000,"output_tokens":300}}}}"#).unwrap();
        parse_json_event(&codex, &mut out);
        assert_eq!(out[0].kind, "usage");
        let usage = out[0].usage.clone().unwrap();
        assert!(usage.cumulative);
        assert_eq!((usage.input_tokens, usage.cache_read_tokens, usage.output_tokens, usage.cost_usd), (Some(5000), Some(4000), Some(300), None));

        out.clear();
        let exec: Value = serde_json::from_str(r#"{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":2}}"#).unwrap();
        parse_json_event(&exec, &mut out);
        assert!(!out[0].usage.as_ref().unwrap().cumulative);

        // A result without usage carries none.
        out.clear();
        let bare: Value = serde_json::from_str(r#"{"type":"result","result":"ok"}"#).unwrap();
        parse_json_event(&bare, &mut out);
        assert!(out[0].usage.is_none());
        // A token_count with no totals yet says nothing.
        out.clear();
        let empty: Value = serde_json::from_str(r#"{"type":"event_msg","payload":{"type":"token_count","info":null}}"#).unwrap();
        parse_json_event(&empty, &mut out);
        assert!(out.is_empty());
    }

    fn argv(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn classifies_headless_invocations_and_ignores_interactive_sessions() {
        assert_eq!(classify_headless_argv(&argv(&["codex", "exec", "review diff"])).map(|(p, _)| p), Some("codex"));
        assert_eq!(classify_headless_argv(&argv(&["claude", "--dangerously-skip-permissions", "-p", "-"])).map(|(p, _)| p), Some("claude"));
        assert_eq!(classify_headless_argv(&argv(&["claude", "--output-format", "stream-json", "--verbose"])).map(|(p, _)| p), Some("claude"));
        assert_eq!(classify_headless_argv(&argv(&["agy", "-p", "summarize"])).map(|(p, _)| p), Some("gemini"));
        assert_eq!(classify_headless_argv(&argv(&["gemini", "--prompt", "hi"])).map(|(p, _)| p), Some("gemini"));
        // Interactive sessions and daemons must not trigger auto-split.
        assert!(classify_headless_argv(&argv(&["claude"])).is_none());
        assert!(classify_headless_argv(&argv(&["codex", "--yolo"])).is_none());
        assert!(classify_headless_argv(&argv(&["codex", "app-server", "--managed-daemon"])).is_none());
        assert!(classify_headless_argv(&argv(&["agy", "--dangerously-skip-permissions"])).is_none());
    }

    #[test]
    fn finds_headless_child_below_interactive_agent() {
        let rows = vec![
            ProcessRow { pid: 10, parent: Some(1), argv: argv(&["agy", "--dangerously-skip-permissions"]) },
            ProcessRow { pid: 11, parent: Some(10), argv: argv(&["zsh", "-c", "claude -p -"]) },
            ProcessRow { pid: 12, parent: Some(11), argv: argv(&["claude", "-p", "-", "--output-format", "stream-json"]) },
            ProcessRow { pid: 20, parent: Some(10), argv: argv(&["codex", "exec", "audit"]) },
        ];
        let found = find_headless_descendants(10, &rows);
        assert_eq!(found.len(), 2);
        // BFS visits direct child (20) before grandchild (12).
        assert_eq!(found[0].0, 20);
        assert_eq!(found[0].1, "codex");
        assert_eq!(found[1].0, 12);
        assert_eq!(found[1].1, "claude");
    }

    #[test]
    fn picks_live_log_or_jsonl_from_lsof() {
        let lsof = "p12\nn/dev/null\nn/tmp/opus-live.log\nn/home/u/.claude/projects/-x/2c975569-13c1-43b2-8e7a-f88d6138d7d8.jsonl\n";
        let (path, sid) = pick_log_from_lsof(lsof);
        assert_eq!(path.as_deref(), Some("/tmp/opus-live.log"));
        assert_eq!(sid.as_deref(), Some("2c975569-13c1-43b2-8e7a-f88d6138d7d8"));
    }

    #[test]
    fn parses_claude_stream_json_codex_rollout_and_ansi_logs() {
        let raw = [
            r#"{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"Checking layout"},{"type":"tool_use","name":"Edit","input":{"file_path":"src/App.tsx"}},{"type":"text","text":"Updated layout."}]}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call","name":"shell","arguments":"{\"command\":\"cargo test\"}"}}"#,
            "[20:43:11] [OPUS] Done.",
        ].join("\n");
        let events = parse_headless_chunk(&raw, "claude");
        assert_eq!(events.len(), 5);
        assert_eq!(events[0].kind, "thinking");
        assert_eq!(events[1].kind, "tool");
        assert_eq!(events[1].label.as_deref(), Some("Edit"));
        assert_eq!(events[2].kind, "text");
        assert_eq!(events[3].kind, "tool");
        assert_eq!(events[4].kind, "ansi");
    }

    #[test]
    fn parses_tool_results_diffs_and_exit_codes() {
        let raw = [
            r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Edit","input":{"file_path":"a.ts","old_string":"let a = 1","new_string":"let a = 2"}}]}}"#,
            r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call","name":"shell","call_id":"c9","arguments":"{\"command\":\"npm test\"}"}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call_output","call_id":"c9","output":"{\"output\":\"fail\",\"metadata\":{\"exit_code\":1}}"}}"#,
        ]
        .join("\n");
        let ev = parse_headless_chunk(&raw, "claude");
        assert_eq!(ev.len(), 4);
        assert_eq!(ev[0].diff.as_deref(), Some("-let a = 1\n+let a = 2"));
        assert_eq!(ev[0].tool_id.as_deref(), Some("t1"));
        assert_eq!((ev[1].kind.as_str(), ev[1].tool_id.as_deref()), ("tool_result", Some("t1")));
        assert_eq!(ev[3].exit_code, Some(1));
        assert_eq!(ev[3].is_error, Some(true));
        assert_eq!(ev[3].text, "fail");
    }

    #[test]
    fn parses_antigravity_prompt_and_planner_steps() {
        let raw = [
            "{\"type\":\"USER_INPUT\",\"content\":\"<USER_REQUEST>\\nReply OK\\n</USER_REQUEST>\\n<X>y</X>\"}",
            r#"{"type":"PLANNER_RESPONSE","content":"OK","tool_calls":[{"name":"read_file","args":{"Path":"/x"}}]}"#,
        ]
        .join("\n");
        let ev = parse_headless_chunk(&raw, "gemini");
        assert_eq!((ev[0].kind.as_str(), ev[0].text.as_str()), ("status", "Reply OK"));
        assert_eq!(ev[1].kind, "text");
        assert_eq!(ev[2].label.as_deref(), Some("read_file"));
    }

    #[test]
    fn finds_gemini_transcript_created_by_the_run() {
        let root = std::env::temp_dir().join(format!("bs-hw-brain-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let logs = root.join("abc-123/.system_generated/logs");
        fs::create_dir_all(&logs).unwrap();
        fs::write(logs.join("transcript.jsonl"), "{}\n").unwrap();
        // A folder with no transcript is ignored.
        fs::create_dir_all(root.join("empty")).unwrap();
        let (path, id) = recent_gemini_transcript(&root, 0);
        assert!(path.unwrap().ends_with("abc-123/.system_generated/logs/transcript.jsonl"));
        assert_eq!(id.as_deref(), Some("abc-123"));
        // Anything born before the process started belongs to someone else.
        let future = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
            + 60_000;
        assert_eq!(recent_gemini_transcript(&root, future), (None, None));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn exit_detection_rejects_zombies_and_reused_pids() {
        assert!(same_live_process(false, 1000, Some(1_000_400)));
        assert!(same_live_process(false, 1000, None));
        assert!(!same_live_process(true, 1000, Some(1_000_000)));
        assert!(!same_live_process(false, 5000, Some(1_000_000)));
    }
}
