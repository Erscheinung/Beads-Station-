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
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessEvent {
    /// "text" | "thinking" | "tool" | "result" | "ansi" | "status"
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeadlessTailChunk {
    pub alive: bool,
    pub offset: u64,
    pub events: Vec<HeadlessEvent>,
    pub log_path: Option<String>,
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

/// Fallback when a headless Codex/Claude run writes through a daemon: find a
/// rollout/session file for `cwd` modified within the last 2 minutes.
fn recent_session_for_cwd(provider: &str, cwd: &str) -> (Option<String>, Option<String>) {
    let Ok((claude_home, codex_home)) = homes() else { return (None, None) };
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let cutoff = now_ms.saturating_sub(120_000);
    if provider == "codex" {
        let needle = format!("\"cwd\":{}", Value::String(cwd.to_string()));
        for (path, m) in codex_rollouts(&codex_home).into_iter().take(12) {
            if m < cutoff {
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
            .filter(|(_, m)| *m >= cutoff)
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
        events.push(HeadlessEvent {
            kind: "ansi".into(),
            label: None,
            text: clip(line, MAX_EVENT_CHARS),
            at: None,
        });
    }
    events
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
                            out.push(HeadlessEvent { kind: "text".into(), label: None, text: clip(t, MAX_EVENT_CHARS), at: at.clone() });
                        }
                    }
                    Some("thinking") => {
                        if let Some(t) = b.get("thinking").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                            out.push(HeadlessEvent { kind: "thinking".into(), label: Some("Thinking".into()), text: clip(t, 600), at: at.clone() });
                        }
                    }
                    Some("tool_use") => {
                        let name = b.get("name").and_then(Value::as_str).unwrap_or("tool");
                        let summary = summarize_tool_input(b.get("input"));
                        out.push(HeadlessEvent { kind: "tool".into(), label: Some(name.into()), text: summary, at: at.clone() });
                    }
                    _ => {}
                }
            }
        }
        return;
    }
    if kind == "result" {
        if let Some(t) = v.get("result").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            out.push(HeadlessEvent { kind: "result".into(), label: Some("Result".into()), text: clip(t, MAX_EVENT_CHARS), at });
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
                        out.push(HeadlessEvent { kind: "text".into(), label: None, text: clip(t, MAX_EVENT_CHARS), at: at.clone() });
                    }
                }
            }
            Some("function_call" | "custom_tool_call") => {
                let name = payload.get("name").and_then(Value::as_str).unwrap_or("tool");
                let text = payload
                    .get("input")
                    .and_then(Value::as_str)
                    .map(|s| clip(s, 300))
                    .or_else(|| {
                        payload
                            .get("arguments")
                            .and_then(Value::as_str)
                            .and_then(|s| serde_json::from_str::<Value>(s).ok())
                            .map(|val| summarize_tool_input(Some(&val)))
                    })
                    .unwrap_or_default();
                out.push(HeadlessEvent { kind: "tool".into(), label: Some(name.into()), text, at });
            }
            Some("reasoning") => {
                let summary = payload
                    .get("summary")
                    .and_then(Value::as_array)
                    .and_then(|arr| arr.iter().find_map(|x| x.get("text").and_then(Value::as_str)))
                    .unwrap_or("Reasoning…");
                out.push(HeadlessEvent { kind: "thinking".into(), label: Some("Reasoning".into()), text: clip(summary, 600), at });
            }
            _ => {}
        }
        return;
    }

    // 3. Antigravity transcript JSONL (`PLANNER_RESPONSE`)
    if kind == "PLANNER_RESPONSE" {
        if let Some(thinking) = v.get("thinking").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            out.push(HeadlessEvent { kind: "thinking".into(), label: Some("Thinking".into()), text: clip(thinking, 600), at: at.clone() });
        }
        if let Some(text) = v.get("content").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            out.push(HeadlessEvent { kind: "text".into(), label: None, text: clip(text, MAX_EVENT_CHARS), at: at.clone() });
        }
        for call in v.get("tool_calls").and_then(Value::as_array).into_iter().flatten() {
            let name = call.get("name").and_then(Value::as_str).unwrap_or("tool");
            let summary = summarize_tool_input(call.get("args"));
            out.push(HeadlessEvent { kind: "tool".into(), label: Some(name.into()), text: summary, at: at.clone() });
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
        use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
        let Some(leader) = pty_leader_pid(id) else {
            return Ok(Vec::new());
        };
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .with_cmd(UpdateKind::Always)
                .with_cwd(UpdateKind::Always),
        );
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
        let mut out = Vec::new();
        for (pid, provider, command_summary) in found {
            let parent = rows.iter().find(|r| r.pid == pid).and_then(|r| r.parent);
            let siblings: Vec<u32> = parent
                .map(|pp| rows.iter().filter(|r| r.parent == Some(pp)).map(|r| r.pid).collect())
                .unwrap_or_default();
            let cwd = system
                .process(Pid::from_u32(pid))
                .and_then(|p| p.cwd())
                .map(|c| c.to_string_lossy().into_owned());
            let (mut log_path, mut session_id) = discover_log_for_pid(pid, &siblings);
            if log_path.is_none() {
                if let Some(ref folder) = cwd {
                    let (fallback_path, fallback_sid) = recent_session_for_cwd(provider, folder);
                    log_path = fallback_path;
                    session_id = session_id.or(fallback_sid);
                }
            }
            out.push(HeadlessAgentInfo {
                pid,
                provider: provider.to_string(),
                cwd,
                command_summary,
                log_path,
                session_id,
            });
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Incrementally tail a headless agent's live log or session JSONL file.
#[tauri::command]
pub async fn headless_agent_tail(
    pid: u32,
    log_path: Option<String>,
    provider: String,
    cwd: Option<String>,
    offset: u64,
) -> Result<HeadlessTailChunk, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
        let mut system = System::new();
        let p = Pid::from_u32(pid);
        system.refresh_processes_specifics(ProcessesToUpdate::Some(&[p]), true, ProcessRefreshKind::nothing());
        let alive = system.process(p).is_some();

        let mut resolved = log_path;
        if resolved.is_none() {
            if let Some(ref folder) = cwd {
                resolved = recent_session_for_cwd(&provider, folder).0;
            }
        }
        let Some(path_str) = resolved.clone() else {
            return Ok(HeadlessTailChunk { alive, offset, events: Vec::new(), log_path: None });
        };
        let path = Path::new(&path_str);
        if !is_allowed_tail_path(path) {
            return Err("Log path is outside allowed agent directories".into());
        }
        let Ok(mut file) = File::open(path) else {
            return Ok(HeadlessTailChunk { alive, offset, events: Vec::new(), log_path: resolved });
        };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        // If truncated/recreated (e.g. `: > /tmp/opus-live.log`), start from 0.
        let mut start = if offset > len { 0 } else { offset };
        if start == 0 && len > MAX_TAIL_BYTES {
            start = len - MAX_TAIL_BYTES;
        }
        if start >= len {
            return Ok(HeadlessTailChunk { alive, offset: len, events: Vec::new(), log_path: resolved });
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
        Ok(HeadlessTailChunk {
            alive,
            offset: start + consumed as u64,
            events,
            log_path: resolved,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
