//! Search across every Claude and Codex session on this Mac (Code-d2o.6).
//!
//! History searches inside one conversation. This looks through all session
//! files, in every folder, newest first: "stash project.godot" finds each
//! conversation that mentions both words, with a snippet, its folder and id.
//!
//! Bounded so it stays fast on a big history: only files touched in the last
//! `days`, at most `MAX_FILE_BYTES` read per file, a total byte budget and a
//! time budget, and a cap on hits. Read-only; no index is built or stored.
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::transcripts::{clean_user_text, codex_id, codex_rollouts, is_codex_preamble, is_session_id, jsonl_files, read_window};

const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;
const TOTAL_BYTES: u64 = 600 * 1024 * 1024;
const TIME_BUDGET: Duration = Duration::from_secs(6);
const MAX_HITS: usize = 60;
const SNIPPET_CHARS: usize = 90;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub provider: String,
    pub id: String,
    /// The folder the session ran in, when the file says.
    pub cwd: Option<String>,
    pub title: String,
    pub snippet: String,
    /// "user" or "assistant": who wrote the matching text.
    pub role: String,
    pub matches: usize,
    pub modified_ms: u64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub hits: Vec<SearchHit>,
    pub files_searched: usize,
    /// True when a budget ran out before every file was read.
    pub partial: bool,
}

/// Lowercased words of the query; at least one, each kept short.
pub(crate) fn words(query: &str) -> Vec<String> {
    query.split_whitespace().map(|w| w.to_lowercase()).filter(|w| !w.is_empty()).take(8).map(|w| w.chars().take(64).collect()).collect()
}

/// `text` contains every word (case-insensitive).
fn matches_all(lower: &str, words: &[String]) -> bool {
    words.iter().all(|w| lower.contains(w.as_str()))
}

/// A short excerpt around the first word, on one line.
pub(crate) fn snippet(text: &str, word: &str) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let lower = flat.to_lowercase();
    let at = lower.find(word).unwrap_or(0);
    // Work in chars so a cut never splits a multi-byte character.
    let chars: Vec<char> = flat.chars().collect();
    let char_at = flat[..at.min(flat.len())].chars().count();
    // A third of the excerpt before the word, the rest after it.
    let start = char_at.saturating_sub(SNIPPET_CHARS / 3);
    let end = (start + SNIPPET_CHARS).min(chars.len());
    let mut out: String = chars[start..end].iter().collect();
    if start > 0 { out = format!("…{out}") }
    if end < chars.len() { out.push('…') }
    out
}

/// The readable text of one session line, and who wrote it. None for tool calls, metadata and preambles.
pub(crate) fn line_text(provider: &str, value: &Value) -> Option<(String, &'static str)> {
    if provider == "claude" {
        let role = match value.get("type").and_then(Value::as_str)? { "user" => "user", "assistant" => "assistant", _ => return None };
        if value.get("isSidechain").and_then(Value::as_bool) == Some(true) { return None }
        let content = value.get("message")?.get("content")?;
        let text = match content {
            Value::String(text) => text.clone(),
            Value::Array(items) => items.iter().filter(|i| i.get("type").and_then(Value::as_str) == Some("text")).filter_map(|i| i.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
            _ => return None,
        };
        let text = if role == "user" { clean_user_text(&text)? } else { text };
        (!text.trim().is_empty()).then_some((text, role))
    } else {
        let payload = value.get("payload")?;
        if value.get("type").and_then(Value::as_str) != Some("response_item") || payload.get("type").and_then(Value::as_str) != Some("message") { return None }
        let role = match payload.get("role").and_then(Value::as_str)? { "user" => "user", "assistant" => "assistant", _ => return None };
        let text = payload.get("content")?.as_array()?.iter().filter_map(|i| i.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n");
        if role == "user" && is_codex_preamble(&text) { return None }
        (!text.trim().is_empty()).then_some((text, role))
    }
}

/// Search one file. Returns a hit when any message has every word.
pub(crate) fn search_text(provider: &str, id: &str, text: &str, words: &[String], modified: u64) -> Option<SearchHit> {
    let first = words.first()?;
    let mut cwd: Option<String> = None;
    let mut title: Option<String> = None;
    let mut found: Option<(String, &'static str)> = None;
    let mut count = 0;
    for line in text.lines() {
        // Cheap test first: most lines never mention the first word.
        let lower_line = line.to_lowercase();
        let wanted = lower_line.contains(first.as_str());
        let needs_meta = cwd.is_none() || title.is_none();
        if !wanted && !needs_meta { continue }
        let Ok(value) = serde_json::from_str::<Value>(line) else { continue };
        if cwd.is_none() {
            cwd = value.get("cwd").or_else(|| value.get("payload").and_then(|p| p.get("cwd"))).and_then(Value::as_str).map(str::to_string);
        }
        let Some((message, role)) = line_text(provider, &value) else { continue };
        if title.is_none() && role == "user" {
            title = Some(message.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(90).collect());
        }
        if wanted && matches_all(&message.to_lowercase(), words) {
            count += 1;
            if found.is_none() { found = Some((message, role)) }
        }
    }
    let (message, role) = found?;
    Some(SearchHit {
        provider: provider.into(),
        id: id.into(),
        cwd,
        title: title.unwrap_or_else(|| "Untitled session".into()),
        snippet: snippet(&message, first),
        role: role.into(),
        matches: count,
        modified_ms: modified,
    })
}

/// Every session file, newest first, with its provider and id.
fn session_files(claude_home: &Path, codex_home: &Path, since_ms: u64) -> Vec<(String, String, PathBuf, u64)> {
    let mut files = Vec::new();
    for project in fs::read_dir(claude_home.join("projects")).into_iter().flatten().flatten() {
        for (path, modified) in jsonl_files(&project.path()) {
            if modified < since_ms { break }
            let Some(id) = path.file_stem().and_then(|s| s.to_str()).map(str::to_string) else { continue };
            if is_session_id(&id) { files.push(("claude".to_string(), id, path, modified)) }
        }
    }
    for (path, modified) in codex_rollouts(codex_home) {
        if modified < since_ms { continue }
        if let Some(id) = codex_id(&path) { files.push(("codex".to_string(), id, path, modified)) }
    }
    files.sort_by(|a, b| b.3.cmp(&a.3));
    files
}

pub(crate) fn search(claude_home: &Path, codex_home: &Path, query: &str, days: u64, now_ms: u64) -> SearchResult {
    let words = words(query);
    if words.is_empty() || words.iter().map(|w| w.len()).sum::<usize>() < 2 {
        return SearchResult { hits: Vec::new(), files_searched: 0, partial: false };
    }
    let since = now_ms.saturating_sub(days.max(1) * 86_400_000);
    let started = Instant::now();
    let mut budget = TOTAL_BYTES;
    let mut hits = Vec::new();
    let mut searched = 0;
    let mut partial = false;
    for (provider, id, path, modified) in session_files(claude_home, codex_home, since) {
        if hits.len() >= MAX_HITS || budget == 0 || started.elapsed() > TIME_BUDGET { partial = true; break }
        // The newest part of a long session is the most likely to matter: read its end.
        let Ok((text, _)) = read_window(&path, MAX_FILE_BYTES.min(budget), true) else { continue };
        budget = budget.saturating_sub(text.len() as u64);
        searched += 1;
        if let Some(hit) = search_text(&provider, &id, &text, &words, modified) {
            hits.push(hit);
        }
    }
    SearchResult { hits, files_searched: searched, partial }
}

#[tauri::command]
pub async fn transcripts_search(query: String, days: Option<u64>) -> Result<SearchResult, String> {
    if query.len() > 400 { return Err("That search is too long".into()) }
    let (claude_home, codex_home) = crate::transcripts::homes()?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    tauri::async_runtime::spawn_blocking(move || search(&claude_home, &codex_home, &query, days.unwrap_or(90).min(3650), now))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const CLAUDE: &str = concat!(
        "{\"type\":\"user\",\"cwd\":\"/tmp/game\",\"message\":{\"role\":\"user\",\"content\":\"Why does the stash break project.godot?\"}}\n",
        "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"The stash rewrote project.godot imports.\"},{\"type\":\"tool_use\",\"name\":\"Bash\",\"input\":{}}]}}\n",
        "{\"type\":\"assistant\",\"isSidechain\":true,\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"stash project.godot from a subagent\"}]}}\n",
    );

    #[test]
    fn finds_a_session_with_every_word_and_counts_messages() {
        let hit = search_text("claude", "abc", CLAUDE, &words("Stash  PROJECT.godot"), 5).unwrap();
        assert_eq!(hit.cwd.as_deref(), Some("/tmp/game"));
        assert_eq!(hit.title, "Why does the stash break project.godot?");
        assert_eq!(hit.role, "user");
        assert_eq!(hit.matches, 2, "the sidechain line is not counted");
        assert!(hit.snippet.to_lowercase().contains("stash"));
        assert!(search_text("claude", "abc", CLAUDE, &words("stash nowhere"), 5).is_none());
    }

    #[test]
    fn codex_preambles_and_tool_output_do_not_match() {
        let codex = concat!(
            "{\"type\":\"session_meta\",\"payload\":{\"cwd\":\"/tmp/app\"}}\n",
            "{\"type\":\"response_item\",\"payload\":{\"type\":\"message\",\"role\":\"user\",\"content\":[{\"type\":\"input_text\",\"text\":\"<environment_context>flaky deploy</environment_context>\"}]}}\n",
            "{\"type\":\"response_item\",\"payload\":{\"type\":\"function_call_output\",\"output\":\"flaky deploy\"}}\n",
            "{\"type\":\"response_item\",\"payload\":{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"The flaky deploy is a race.\"}]}}\n",
        );
        let hit = search_text("codex", "id", codex, &words("flaky deploy"), 1).unwrap();
        assert_eq!(hit.cwd.as_deref(), Some("/tmp/app"));
        assert_eq!((hit.role.as_str(), hit.matches), ("assistant", 1));
    }

    #[test]
    fn snippets_are_short_one_line_and_char_safe() {
        let long = format!("{} needle ünïcödé {}", "a ".repeat(200), "b ".repeat(200));
        let cut = snippet(&long, "needle");
        assert!(cut.starts_with('…') && cut.ends_with('…'));
        assert!(cut.contains("needle ünïcödé"));
        assert!(cut.chars().count() <= SNIPPET_CHARS + 2);
        assert!(!snippet("one\ntwo   three", "two").contains('\n'));
    }

    #[test]
    fn walks_files_newest_first_within_the_window() {
        let base = std::env::temp_dir().join(format!("bs-search-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let claude = base.join("claude");
        let codex = base.join("codex");
        let dir = claude.join("projects").join("-tmp-game");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("11111111-1111-1111-1111-111111111111.jsonl"), CLAUDE).unwrap();
        let found = search(&claude, &codex, "stash godot", 30, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64);
        assert_eq!(found.hits.len(), 1);
        assert_eq!(found.files_searched, 1);
        assert!(search(&claude, &codex, "x", 30, u64::MAX / 2).hits.is_empty(), "one-letter searches return nothing");
        let _ = fs::remove_dir_all(&base);
    }
}
