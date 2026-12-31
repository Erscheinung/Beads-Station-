//! Explorer and editor for the agent CLIs' own configuration (Code-d2o.4, Code-h5p.11).
//!
//! Claude Code, Codex and Gemini/Antigravity each keep settings, instruction
//! files (CLAUDE.md, AGENTS.md, GEMINI.md), agents, skills, commands and MCP
//! servers in a few known places, globally under the home folder and per
//! project. This module lists exactly those places and reads one file at a
//! time for display.
//!
//! Rules:
//! - Only files under the known roots are listed or read; the page names a
//!   file by (root, relative path) and the path is re-checked here.
//! - Credential files are never listed or read (auth.json, oauth_creds.json,
//!   ~/.claude.json, keychains, anything named like a token or credential).
//! - Values whose key looks secret (token, key, secret, password, auth...) and
//!   strings that look like API keys are masked before the text leaves Rust.
//! - A file is written only on an explicit Save or setting change, only at a path
//!   `list` could offer, never when any of its values are masked as secrets, and
//!   only if it still holds what the page was shown. The previous text is kept in
//!   the app's own `config-backups` folder first.
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_READ: u64 = 256 * 1024;
const MAX_FILES_PER_DIR: usize = 200;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConfigEntry {
    /// "global" (home folder) or "project" (the open workspace).
    pub root: String,
    /// Path relative to that root, with `/` separators.
    pub rel: String,
    /// Section heading: Settings, Instructions, Agents, Skills, Commands, MCP.
    pub group: String,
    /// Shown path, with `~` for the home folder.
    pub display: String,
    /// Full path, for "Open in editor".
    pub path: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFile {
    pub display: String,
    pub path: String,
    pub text: String,
    pub truncated: bool,
    pub masked: usize,
    /// Names the exact bytes shown, so a save can tell whether the file changed since.
    pub revision: String,
}

/// Names that are never listed or read, whatever folder they are in.
fn denied(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(lower.as_str(), "auth.json" | "oauth_creds.json" | "google_accounts.json" | ".claude.json" | "installation_id" | "credentials.json" | ".credentials.json")
        || lower.contains("token")
        || lower.contains("credential")
        || lower.contains("secret")
        || lower.ends_with(".pem")
        || lower.ends_with(".key")
        || lower.ends_with(".db")
        || lower.ends_with(".sqlite")
}

/// (relative path, group) patterns per provider and root. A trailing `/*.ext`
/// lists that folder's files; `/*/NAME` lists NAME inside each subfolder.
fn patterns(provider: &str, root: &str) -> &'static [(&'static str, &'static str)] {
    match (provider, root) {
        ("claude", "global") => &[
            (".claude/settings.json", "Settings"),
            (".claude/settings.local.json", "Settings"),
            (".claude/keybindings.json", "Settings"),
            (".claude/CLAUDE.md", "Instructions"),
            (".claude/agents/*.md", "Agents"),
            (".claude/commands/*.md", "Commands"),
            (".claude/skills/*/SKILL.md", "Skills"),
        ],
        ("claude", "project") => &[
            (".claude/settings.json", "Settings"),
            (".claude/settings.local.json", "Settings"),
            ("CLAUDE.md", "Instructions"),
            ("CLAUDE.local.md", "Instructions"),
            (".claude/CLAUDE.md", "Instructions"),
            (".claude/agents/*.md", "Agents"),
            (".claude/commands/*.md", "Commands"),
            (".claude/skills/*/SKILL.md", "Skills"),
            (".mcp.json", "MCP"),
        ],
        ("codex", "global") => &[
            (".codex/config.toml", "Settings"),
            (".codex/AGENTS.md", "Instructions"),
            (".codex/agents/*.toml", "Agents"),
            (".codex/prompts/*.md", "Commands"),
            (".codex/skills/*/SKILL.md", "Skills"),
        ],
        ("codex", "project") => &[
            (".codex/config.toml", "Settings"),
            ("AGENTS.md", "Instructions"),
            ("AGENTS.override.md", "Instructions"),
            (".codex/agents/*.toml", "Agents"),
            (".agents/skills/*/SKILL.md", "Skills"),
        ],
        ("gemini", "global") => &[
            (".gemini/settings.json", "Settings"),
            (".gemini/antigravity-cli/settings.json", "Settings"),
            (".gemini/GEMINI.md", "Instructions"),
            (".gemini/config/mcp_config.json", "MCP"),
            (".gemini/commands/*.toml", "Commands"),
            (".gemini/antigravity-cli/agents/*.md", "Agents"),
            (".gemini/antigravity-cli/skills/*/SKILL.md", "Skills"),
            (".gemini/extensions/*/gemini-extension.json", "Extensions"),
        ],
        ("gemini", "project") => &[
            (".gemini/settings.json", "Settings"),
            ("GEMINI.md", "Instructions"),
            (".gemini/commands/*.toml", "Commands"),
        ],
        _ => &[],
    }
}

fn home() -> Result<PathBuf, String> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).filter(|p| p.is_absolute()).ok_or_else(|| "No home folder".to_string())
}

fn display(path: &Path, home: &Path) -> String {
    match path.strip_prefix(home) {
        Ok(rest) => format!("~/{}", rest.to_string_lossy()),
        Err(_) => path.to_string_lossy().into_owned(),
    }
}

fn is_file(path: &Path) -> bool {
    fs::symlink_metadata(path).map(|m| m.is_file()).unwrap_or(false) || fs::metadata(path).map(|m| m.is_file()).unwrap_or(false)
}

/// Expand one pattern under `base` into relative paths that exist.
fn expand(base: &Path, pattern: &str) -> Vec<String> {
    let mut found = Vec::new();
    if let Some((dir, tail)) = pattern.split_once("/*/") {
        let Ok(read) = fs::read_dir(base.join(dir)) else { return found };
        let mut names: Vec<String> = read.flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        for name in names.into_iter().take(MAX_FILES_PER_DIR) {
            let rel = format!("{dir}/{name}/{tail}");
            if !name.starts_with('.') && is_file(&base.join(&rel)) {
                found.push(rel);
            }
        }
    } else if let Some((dir, ext)) = pattern.split_once("/*.") {
        let Ok(read) = fs::read_dir(base.join(dir)) else { return found };
        let mut names: Vec<String> = read
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| !n.starts_with('.') && n.ends_with(&format!(".{ext}")) && !denied(n))
            .collect();
        names.sort();
        for name in names.into_iter().take(MAX_FILES_PER_DIR) {
            let rel = format!("{dir}/{name}");
            if is_file(&base.join(&rel)) {
                found.push(rel);
            }
        }
    } else if is_file(&base.join(pattern)) {
        found.push(pattern.to_string());
    }
    found
}

fn root_dir(root: &str, workspace: Option<&str>) -> Result<PathBuf, String> {
    match root {
        "global" => home(),
        "project" => {
            let path = PathBuf::from(workspace.ok_or("No workspace is open")?);
            if !path.is_absolute() || !path.is_dir() {
                return Err("The workspace folder is not available".into());
            }
            Ok(path)
        }
        _ => Err("Unknown root".into()),
    }
}

pub(crate) fn list(provider: &str, workspace: Option<&str>, home: &Path) -> Vec<ConfigEntry> {
    let mut entries = Vec::new();
    for root in ["global", "project"] {
        let base = match root {
            "global" => home.to_path_buf(),
            _ => match workspace.map(PathBuf::from).filter(|p| p.is_absolute() && p.is_dir()) {
                Some(path) => path,
                None => continue,
            },
        };
        // A workspace that is the home folder would list the global files twice.
        if root == "project" && base == home {
            continue;
        }
        for (pattern, group) in patterns(provider, root) {
            for rel in expand(&base, pattern) {
                let path = base.join(&rel);
                if entries.iter().any(|e: &ConfigEntry| e.path == path.to_string_lossy()) {
                    continue;
                }
                entries.push(ConfigEntry {
                    root: root.into(),
                    rel,
                    group: (*group).into(),
                    display: display(&path, home),
                    path: path.to_string_lossy().into_owned(),
                });
            }
        }
    }
    entries
}

/// Whether `rel` is one of the paths `list` would offer for this provider and root.
pub(crate) fn allowed(provider: &str, root: &str, rel: &str) -> bool {
    if rel.contains("..") || rel.starts_with('/') || rel.split('/').any(|part| part.is_empty() || denied(part)) {
        return false;
    }
    patterns(provider, root).iter().any(|(pattern, _)| {
        if let Some((dir, tail)) = pattern.split_once("/*/") {
            rel.strip_prefix(&format!("{dir}/")).and_then(|rest| rest.split_once('/')).is_some_and(|(name, file)| !name.starts_with('.') && file == tail)
        } else if let Some((dir, ext)) = pattern.split_once("/*.") {
            rel.strip_prefix(&format!("{dir}/")).is_some_and(|name| !name.contains('/') && !name.starts_with('.') && name.ends_with(&format!(".{ext}")))
        } else {
            rel == *pattern
        }
    })
}

fn secret_key(key: &str) -> bool {
    let mut lower = key.to_ascii_lowercase();
    // An author is not an authorization.
    if !lower.contains("authoriz") { lower = lower.replace("author", "") }
    // A key that only names a key binding or a keyboard, not a secret.
    !lower.contains("keybinding")
        && (lower.ends_with("_key")
            || ["token", "secret", "password", "passwd", "apikey", "api_key", "api-key", "auth", "credential", "bearer", "private_key", "client_key", "cookie", "session_key"].iter().any(|word| lower.contains(word)))
}

/// Strings that look like provider keys, wherever they appear.
fn looks_like_key(v: &str) -> bool {
    let prefixed = ["sk-", "sk_", "ghp_", "gho_", "ghs_", "github_pat_", "xoxb-", "xoxp-", "xapp-", "AIza", "glpat-", "ya29.", "npm_", "eyJ", "AKIA"].iter().any(|p| v.starts_with(p));
    prefixed && v.len() >= 16
}

/// `true`, a number of tokens, or a reference to a variable: nothing to hide.
fn harmless(key: &str, value: &str) -> bool {
    let v = value.trim();
    v.is_empty()
        || matches!(v, "true" | "false" | "null")
        || (key.to_ascii_lowercase().contains("tokens") && v.chars().all(|c| c.is_ascii_digit() || c == '_'))
        || (v.starts_with("${") && v.ends_with('}') && !v.contains(":-"))
        || v.strip_prefix('$').is_some_and(|name| !name.is_empty() && name.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_'))
}

/// The end of the quoted string that starts at `i`, and where its content is. None when it does not close on its line.
fn quoted(b: &[u8], i: usize) -> Option<(usize, usize, usize)> {
    let quote = b[i];
    if b[i..].starts_with(&[quote; 3]) {
        let from = i + 3;
        let close = (from..b.len().saturating_sub(2)).find(|&k| b[k..].starts_with(&[quote; 3]))?;
        return Some((from, close, close + 3));
    }
    let mut k = i + 1;
    while k < b.len() && b[k] != b'\n' {
        if b[k] == b'\\' && quote == b'"' {
            k += 2;
            continue;
        }
        if b[k] == quote {
            return Some((i + 1, k, k + 1));
        }
        k += 1;
    }
    None
}

/// Secrets inside one string: a header, `--token x`, `KEY=x` in a command, `?api_key=x` in a URL.
fn hide_in_string(content: &str, offset: usize, hide: &mut Vec<(usize, usize)>) {
    let word = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.');
    let quote = |c: char| matches!(c, '"' | '\'' | '\\');
    let mut from = 0;
    while let Some(start) = content[from..].find(word).map(|k| from + k) {
        let end = content[start..].find(|c| !word(c)).map_or(content.len(), |k| start + k);
        from = end;
        let key = &content[start..end];
        if !secret_key(key) { continue }
        let rest = &content[end..];
        let blank = rest.len() - rest.trim_start_matches(' ').len();
        let ends = |c: char| c.is_whitespace() || quote(c) || matches!(c, '&' | ';');
        let (at, to) = if rest.starts_with('=') || (key.starts_with('-') && blank > 0 && !rest[blank..].starts_with('-')) {
            let mut at = end + blank.max(1);
            // --token="x"
            while content[at..].starts_with(quote) { at += 1 }
            (at, content[at..].find(ends).map_or(content.len(), |k| at + k))
        } else if rest.starts_with(':') && !rest.starts_with("://") {
            // "Name: value" is a header where the name opens the string; after other words it is a sentence.
            let opens = start == 0 || content[..start].ends_with(quote);
            if !opens && rest[1..].starts_with(char::is_whitespace) { continue }
            let at = end + 1;
            (at, content[at..].find(quote).map_or(content.len(), |k| at + k))
        } else {
            continue;
        };
        if !harmless(key, &content[at..to]) { hide.push((offset + at, offset + to)) }
        from = to.max(end);
    }
}

/// Mask secret values in JSON, TOML, YAML or shell-like text. Returns the text and how many values were masked.
///
/// Every `key: value` and `key = value` pair is looked at, not just the first
/// on a line: inline tables, one-line JSON and `--token x` arguments count too.
/// It hides too much rather than too little; `prose` (Markdown) only treats
/// quoted values and `KEY=value` as values, so sentences stay readable.
pub(crate) fn mask_as(text: &str, prose: bool) -> (String, usize) {
    let b = text.as_bytes();
    let mut hide: Vec<(usize, usize)> = Vec::new();
    let mut last: Option<(usize, usize)> = None;
    // Set after an argument such as "--api-key": the next string is its value.
    let mut flag = false;
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        // An apostrophe inside a word is not a quote.
        let opens = c == b'"' || (c == b'\'' && (i == 0 || !b[i - 1].is_ascii_alphanumeric()));
        if let Some((from, to, after)) = opens.then(|| quoted(b, i)).flatten() {
            let content = &text[from..to];
            if flag && !content.starts_with('-') {
                hide.push((from, to));
            } else {
                hide_in_string(content, from, &mut hide);
            }
            flag = false;
            last = Some((from, to));
            i = after;
            continue;
        }
        match c {
            b'=' | b':' => {
                let key = last.take().map(|(from, to)| &text[from..to]).unwrap_or("");
                i += 1;
                if key.contains(char::is_whitespace) || !secret_key(key) || (c == b':' && b[i..].starts_with(b"//")) {
                    continue;
                }
                let mut at = i;
                while at < b.len() && (b[at] == b' ' || b[at] == b'\t') { at += 1 }
                if at >= b.len() || b[at] == b'\n' || b[at] == b'\r' || b[at] == b'{' { i = at; continue }
                if b[at] == b'"' || b[at] == b'\'' {
                    if let Some((from, to, after)) = quoted(b, at) {
                        if !harmless(key, &text[from..to]) { hide.push((from, to)) }
                        i = after;
                        continue;
                    }
                }
                if b[at] == b'[' {
                    // A list of secrets: hide each string in it.
                    let mut k = at + 1;
                    while k < b.len() && b[k] != b']' {
                        match (b[k] == b'"' || b[k] == b'\'').then(|| quoted(b, k)).flatten() {
                            Some((from, to, after)) => { if !harmless(key, &text[from..to]) { hide.push((from, to)) } k = after }
                            None => k += 1,
                        }
                    }
                    i = k;
                    continue;
                }
                // A bare value runs to the end of the line, or of the string it is in.
                let end = (at..b.len()).find(|&k| matches!(b[k], b'\n' | b'\r' | b'"' | b'\'')).unwrap_or(b.len());
                let first = (at..end).find(|&k| matches!(b[k], b',' | b'}' | b' ')).unwrap_or(end);
                if harmless(key, &text[at..first]) { i = first; continue }
                let shell_like = c == b'=' && at == i;
                if prose && !shell_like { continue }
                let value = text[at..if prose { first } else { end }].trim_end().trim_end_matches(',');
                hide.push((at, at + value.len()));
                i = at + value.len().max(1);
            }
            b',' => {
                flag = last.take().is_some_and(|(from, to)| text[from..to].starts_with('-') && secret_key(&text[from..to]));
                i += 1;
            }
            b'\n' => { last = None; i += 1 }
            c if c.is_ascii_whitespace() => i += 1,
            c if c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.') || c >= 0x80 => {
                let from = i;
                while i < b.len() && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'_' | b'-' | b'.') || b[i] >= 0x80) { i += 1 }
                last = Some((from, i));
            }
            _ => { last = None; i += 1 }
        }
    }
    // Whatever it is filed under: strings shaped like a key, and the password in a URL.
    let mut from = 0;
    for (at, c) in text.char_indices().chain([(text.len(), ' ')]) {
        if c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.') { continue }
        if looks_like_key(&text[from..at]) { hide.push((from, at)) }
        from = at + c.len_utf8();
    }
    for (at, _) in text.match_indices("://") {
        let start = at + 3;
        let authority = &text[start..start + text[start..].find(|c: char| c.is_whitespace() || matches!(c, '/' | '"' | '\'' | '?' | '#')).unwrap_or(text.len() - start)];
        let Some(user) = authority.rfind('@').map(|end| &authority[..end]) else { continue };
        if let Some(colon) = user.find(':').filter(|&colon| !harmless("", &user[colon + 1..])) { hide.push((start + colon + 1, start + user.len())) }
    }
    hide.retain(|(from, to)| from < to);
    hide.sort_unstable();
    let mut out = String::with_capacity(text.len());
    let (mut done, mut count) = (0, 0);
    for (from, to) in hide {
        if from < done {
            // Overlaps the one before: hide the longer of the two.
            done = done.max(to);
            continue;
        }
        out.push_str(&text[done..from]);
        out.push_str("••••");
        done = to;
        count += 1;
    }
    out.push_str(&text[done..]);
    (out, count)
}

pub(crate) fn mask(rel: &str, text: &str) -> (String, usize) { mask_as(text, rel.ends_with(".md")) }

#[tauri::command]
pub async fn agent_config_list(provider: String, workspace: Option<String>) -> Result<Vec<ConfigEntry>, String> {
    let home = home()?;
    tauri::async_runtime::spawn_blocking(move || list(&provider, workspace.as_deref(), &home)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn agent_config_read(provider: String, root: String, rel: String, workspace: Option<String>) -> Result<ConfigFile, String> {
    if !allowed(&provider, &root, &rel) {
        return Err("That file is not part of the agent configuration".into());
    }
    let base = root_dir(&root, workspace.as_deref())?;
    let home = home()?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = base.join(&rel);
        // A symlinked file may point anywhere; follow it only if the target is not a denied name.
        let real = fs::canonicalize(&path).map_err(|_| "The file is gone".to_string())?;
        if real.file_name().map(|n| denied(&n.to_string_lossy())).unwrap_or(true) {
            return Err("That file is not shown".to_string());
        }
        let size = fs::metadata(&real).map(|m| m.len()).unwrap_or(0);
        let mut bytes = Vec::new();
        use std::io::Read;
        fs::File::open(&real).and_then(|f| f.take(MAX_READ).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
        let revision = revision(&bytes);
        let (text, masked) = mask(&rel, &String::from_utf8_lossy(&bytes));
        Ok(ConfigFile { display: display(&path, &home), path: path.to_string_lossy().into_owned(), text, truncated: size > MAX_READ, masked, revision })
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------- writing ----------

fn revision(bytes: &[u8]) -> String {
    // FNV-1a: this guards against overwriting someone's edit, not against an attacker.
    let hash = bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ *b as u64).wrapping_mul(0x0000_0100_0000_01b3));
    format!("{}-{hash:016x}", bytes.len())
}

/// The real file behind a listed path. A project file must stay inside the
/// project; a personal one may be a dotfiles symlink, but never to a denied name.
fn write_target(base: &Path, rel: &str, root: &str) -> Result<PathBuf, String> {
    let path = base.join(rel);
    if fs::symlink_metadata(&path).is_err() {
        let parent = path.parent().ok_or("That file has no folder")?;
        fs::create_dir_all(parent).map_err(|e| format!("Could not create the folder: {e}"))?;
        let parent = fs::canonicalize(parent).map_err(|e| e.to_string())?;
        let base = fs::canonicalize(base).map_err(|e| e.to_string())?;
        if !parent.starts_with(&base) {
            return Err("That folder is a link to somewhere else".into());
        }
        return Ok(parent.join(path.file_name().ok_or("That file has no name")?));
    }
    let real = fs::canonicalize(&path).map_err(|_| "The file is gone".to_string())?;
    if real.file_name().map(|n| denied(&n.to_string_lossy())).unwrap_or(true) {
        return Err("That file is not editable here".into());
    }
    if root == "project" && !real.starts_with(fs::canonicalize(base).map_err(|e| e.to_string())?) {
        return Err("That file is a link to a place outside this workspace. Open it in your editor.".into());
    }
    Ok(real)
}

fn check_syntax(rel: &str, text: &str) -> Result<(), String> {
    if rel.ends_with(".json") {
        serde_json::from_str::<serde_json::Value>(text).map(|_| ()).map_err(|e| format!("Not saved: this is not valid JSON (line {}, column {}).", e.line(), e.column()))
    } else if rel.ends_with(".toml") {
        text.parse::<toml_edit::DocumentMut>().map(|_| ()).map_err(|e| format!("Not saved: this is not valid TOML. {}", e.message()))
    } else {
        Ok(())
    }
}

/// One change at a time: two controls changed together would otherwise each
/// read the old file, and the second would undo the first.
static WRITING: std::sync::Mutex<()> = std::sync::Mutex::new(());
fn writing() -> std::sync::MutexGuard<'static, ()> { WRITING.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

/// A new file only its owner can read: settings may hold a key.
fn create_private(path: &Path) -> std::io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path)
}

/// Keep the old text, then replace the file in one step with its permissions intact.
fn replace_file(target: &Path, old: Option<&[u8]>, text: &str, backups: &Path) -> Result<(), String> {
    use std::io::Write;
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let millis = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    // Sorts by age, and two in the same millisecond differ.
    let stamp = format!("{millis}-{:04}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed) % 10_000);
    if let Some(old) = old {
        let kept = fs::create_dir_all(backups).and_then(|_| create_private(&backups.join(format!("{stamp}-{name}")))).and_then(|mut f| f.write_all(old));
        kept.map_err(|e| format!("Not saved: no backup could be made. {e}"))?;
        // The newest forty are enough to get back from a mistake.
        let mut kept: Vec<PathBuf> = fs::read_dir(backups).map(|d| d.flatten().map(|e| e.path()).collect()).unwrap_or_default();
        kept.sort();
        for path in kept.iter().take(kept.len().saturating_sub(40)) {
            let _ = fs::remove_file(path);
        }
    }
    let temporary = target.with_file_name(format!(".{name}.{}.{stamp}.tmp", std::process::id()));
    let mut file = create_private(&temporary).map_err(|e| format!("Not saved: {e}"))?;
    let written = file.write_all(text.as_bytes()).and_then(|_| {
        if let Ok(meta) = fs::metadata(target) {
            file.set_permissions(meta.permissions())?;
        }
        file.sync_all()
    });
    // Windows cannot rename a file that is still open.
    drop(file);
    written.and_then(|_| fs::rename(&temporary, target)).map_err(|e| {
        let _ = fs::remove_file(&temporary);
        format!("Not saved: {e}")
    })
}

/// Save a whole file. `revision` is what the page was shown.
pub(crate) fn save(base: &Path, root: &str, rel: &str, text: &str, shown: &str, backups: &Path) -> Result<String, String> {
    if text.len() as u64 > MAX_READ {
        return Err("Not saved: the file would be longer than 256 KB.".into());
    }
    check_syntax(rel, text)?;
    let _one = writing();
    let target = write_target(base, rel, root)?;
    let old = fs::read(&target).map_err(|e| format!("Not saved: {e}"))?;
    if revision(&old) != shown {
        return Err("Not saved: the file has changed since you opened it. Reload it first.".into());
    }
    if mask(rel, &String::from_utf8_lossy(&old)).1 > 0 {
        return Err("Not saved: this file holds hidden secret values. Edit it in your editor.".into());
    }
    replace_file(&target, Some(&old), text, backups)?;
    Ok(revision(text.as_bytes()))
}

/// The few settings with a control of their own: (file, key path). Only these can be set.
fn setting_file(provider: &str) -> Option<(&'static str, &'static [&'static str])> {
    match provider {
        "claude" => Some((".claude/settings.json", &["model", "effortLevel", "permissions.defaultMode", "alwaysThinkingEnabled", "inputNeededNotifEnabled", "agentPushNotifEnabled"])),
        "codex" => Some((".codex/config.toml", &["model", "model_reasoning_effort", "approval_policy", "sandbox_mode", "hide_agent_reasoning"])),
        "gemini" => Some((".gemini/antigravity-cli/settings.json", &["model", "allowNonWorkspaceAccess"])),
        _ => None,
    }
}

pub(crate) fn read_settings(provider: &str, base: &Path) -> Result<serde_json::Map<String, serde_json::Value>, String> {
    let (rel, keys) = setting_file(provider).ok_or("Unknown agent")?;
    let mut found = serde_json::Map::new();
    let Ok(text) = fs::read_to_string(base.join(rel)) else { return Ok(found) };
    if rel.ends_with(".json") {
        let value: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("{rel} is not valid JSON (line {}).", e.line()))?;
        for key in keys {
            if let Some(v) = value.pointer(&format!("/{}", key.replace('.', "/"))).filter(|v| v.is_string() || v.is_boolean()) {
                found.insert((*key).into(), v.clone());
            }
        }
    } else {
        let doc = text.parse::<toml_edit::DocumentMut>().map_err(|e| format!("{rel} is not valid TOML. {}", e.message()))?;
        for key in keys {
            let Some(item) = doc.get(key) else { continue };
            if let Some(v) = item.as_str() {
                found.insert((*key).into(), v.into());
            } else if let Some(v) = item.as_bool() {
                found.insert((*key).into(), v.into());
            }
        }
    }
    Ok(found)
}

/// Change or (with null) remove one setting, leaving the rest of the file as it is.
pub(crate) fn write_setting(provider: &str, root: &str, base: &Path, key: &str, value: &serde_json::Value, backups: &Path) -> Result<(), String> {
    let (rel, keys) = setting_file(provider).ok_or("Unknown agent")?;
    if !keys.contains(&key) || !(value.is_null() || value.is_boolean() || value.as_str().is_some_and(|s| !s.trim().is_empty() && s.len() <= 200 && !s.chars().any(char::is_control))) {
        return Err("That setting cannot be changed here".into());
    }
    // The Antigravity CLI keeps one personal file and no per-project one.
    if provider == "gemini" && root != "global" {
        return Err("Gemini has no per-workspace settings here".into());
    }
    let _one = writing();
    let target = write_target(base, rel, root)?;
    let old = fs::read(&target).ok();
    let text = String::from_utf8(old.clone().unwrap_or_default()).map_err(|_| "Not saved: the file is not plain text".to_string())?;
    let next = if rel.ends_with(".json") {
        let mut json: serde_json::Value = if text.trim().is_empty() { serde_json::json!({}) } else { serde_json::from_str(&text).map_err(|e| format!("Not saved: the file is not valid JSON (line {}).", e.line()))? };
        let mut at = json.as_object_mut().ok_or("Not saved: the file is not a settings object")?;
        let mut parts: Vec<&str> = key.split('.').collect();
        let last = parts.pop().unwrap_or(key);
        for part in parts {
            at = at.entry(part).or_insert_with(|| serde_json::json!({})).as_object_mut().ok_or("Not saved: that setting has an unexpected shape")?;
        }
        if value.is_null() { at.shift_remove(last); } else { at.insert(last.into(), value.clone()); }
        serde_json::to_string_pretty(&json).map_err(|e| e.to_string())? + "\n"
    } else {
        let mut doc = text.parse::<toml_edit::DocumentMut>().map_err(|e| format!("Not saved: the file is not valid TOML. {}", e.message()))?;
        let new = match value {
            serde_json::Value::Bool(v) => Some(toml_edit::Value::from(*v)),
            serde_json::Value::String(v) => Some(toml_edit::Value::from(v.as_str())),
            _ => None,
        };
        match new {
            None => { doc.remove(key); }
            Some(mut new) => match doc.get_mut(key).and_then(|item| item.as_value_mut()) {
                // Keep the spacing and any comment at the end of the line.
                Some(existing) => { *new.decor_mut() = existing.decor().clone(); *existing = new; }
                None => { doc.insert(key, toml_edit::Item::Value(new)); }
            },
        }
        doc.to_string()
    };
    replace_file(&target, old.as_deref(), &next, backups)
}

fn backups_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path().app_data_dir().map(|dir| dir.join("config-backups")).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn agent_config_save(app: tauri::AppHandle, provider: String, root: String, rel: String, workspace: Option<String>, text: String, revision: String) -> Result<String, String> {
    if !allowed(&provider, &root, &rel) {
        return Err("That file is not part of the agent configuration".into());
    }
    let (base, backups) = (root_dir(&root, workspace.as_deref())?, backups_dir(&app)?);
    tauri::async_runtime::spawn_blocking(move || save(&base, &root, &rel, &text, &revision, &backups)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn agent_config_settings(provider: String, root: String, workspace: Option<String>) -> Result<serde_json::Map<String, serde_json::Value>, String> {
    let base = root_dir(&root, workspace.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || read_settings(&provider, &base)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn agent_config_set(app: tauri::AppHandle, provider: String, root: String, workspace: Option<String>, key: String, value: serde_json::Value) -> Result<(), String> {
    let (base, backups) = (root_dir(&root, workspace.as_deref())?, backups_dir(&app)?);
    tauri::async_runtime::spawn_blocking(move || write_setting(&provider, &root, &base, &key, &value, &backups)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bs-agent-config-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(base: &Path, rel: &str, text: &str) {
        let path = base.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    #[test]
    fn lists_known_files_and_never_credentials() {
        let home = scratch("home");
        let project = scratch("project");
        write(&home, ".claude/settings.json", "{}");
        write(&home, ".claude/agents/reviewer.md", "x");
        write(&home, ".claude/skills/deploy/SKILL.md", "x");
        write(&home, ".claude/skills/.hidden/SKILL.md", "x");
        write(&home, ".claude.json", "{\"oauthAccount\":{}}");
        write(&home, ".codex/auth.json", "{}");
        write(&home, ".codex/config.toml", "model = \"x\"");
        write(&project, "CLAUDE.md", "# rules");
        write(&project, ".mcp.json", "{}");
        let claude: Vec<String> = list("claude", Some(project.to_str().unwrap()), &home).into_iter().map(|e| format!("{}:{}", e.root, e.rel)).collect();
        assert_eq!(claude, vec![
            "global:.claude/settings.json",
            "global:.claude/agents/reviewer.md",
            "global:.claude/skills/deploy/SKILL.md",
            "project:CLAUDE.md",
            "project:.mcp.json",
        ]);
        let codex: Vec<String> = list("codex", None, &home).into_iter().map(|e| e.rel).collect();
        assert_eq!(codex, vec![".codex/config.toml"]);
        let shown = list("claude", None, &home);
        assert!(shown[0].display.starts_with("~/"));
    }

    #[test]
    fn reads_only_listed_shapes() {
        assert!(allowed("claude", "global", ".claude/settings.json"));
        assert!(allowed("claude", "global", ".claude/agents/a.md"));
        assert!(allowed("claude", "global", ".claude/skills/deploy/SKILL.md"));
        assert!(!allowed("claude", "global", ".claude/skills/deploy/run.sh"));
        assert!(!allowed("claude", "global", ".claude/agents/../../.ssh/id_rsa"));
        assert!(!allowed("claude", "global", ".claude.json"));
        assert!(!allowed("codex", "global", ".codex/auth.json"));
        assert!(!allowed("gemini", "global", ".gemini/oauth_creds.json"));
        assert!(!allowed("claude", "global", "/etc/passwd"));
        assert!(!allowed("claude", "nowhere", ".claude/settings.json"));
    }

    #[test]
    fn masks_secret_values_and_key_shaped_strings() {
        let text = "{\n  \"env\": {\n    \"ANTHROPIC_API_KEY\": \"sk-ant-abcdefghijklmnop\",\n    \"DEBUG\": \"1\"\n  },\n  \"apiKeyHelper\": \"~/bin/key.sh\",\n  \"model\": \"opus\"\n}\n";
        let (masked, count) = mask("a.json", text);
        assert!(!masked.contains("sk-ant-abcdefghijklmnop"), "{masked}");
        assert!(masked.contains("\"DEBUG\": \"1\""));
        assert!(masked.contains("\"model\": \"opus\""));
        assert!(count >= 2);
        let (toml, _) = mask("a.toml", "bearer_token = \"abc\"\nmodel = \"gpt\"\n");
        assert_eq!(toml, "bearer_token = \"••••\"\nmodel = \"gpt\"\n");
        let (inline, n) = mask("a.toml", "args = [\"--key\", \"ghp_0123456789abcdefghij\"]\n");
        assert!(!inline.contains("ghp_0123456789abcdefghij") && n == 1, "{inline}");
        // Structure is kept: an object under a secret-sounding key is not replaced.
        let (nested, _) = mask("a.json", "\"auth\": {\n");
        assert_eq!(nested, "\"auth\": {\n");
    }

    #[test]
    fn masks_every_pair_on_a_line_and_leaves_harmless_values() {
        for (text, gone) in [
            ("env = { GITHUB_TOKEN = \"internal_tok_1234\", MODE = \"dev\" }", "internal_tok_1234"),
            ("http_headers = { Authorization = \"Bearer abc.def\" }", "abc.def"),
            ("{\"model\":\"opus\",\"env\":{\"MY_API_KEY\":\"hush\",\"A\":\"1\"}}", "hush"),
            ("url = \"https://user:p4ss@example.com/o/r\"", "p4ss"),
            ("args = [\"--api-key\", \"hush\"]", "hush"),
            ("\"args\": [\n  \"--token\",\n  \"hush\"\n]", "hush"),
            ("args = [\"--token=hush\"]", "hush"),
            ("args = [\"-H\", \"Authorization: Bearer hush\"]", "hush"),
            ("url = \"https://example.com/sse?mode=a&api_key=hush&x=1\"", "hush"),
            ("\"command\": \"env API_TOKEN=hush npx server\"", "hush"),
            ("\"command\": \"curl -H 'Authorization: Bearer hush' https://example.com\"", "hush"),
            ("command = 'curl -H \"X-Api-Key: hush\" https://example.com'", "hush"),
            ("\"command\": \"curl -H \\\"Authorization: Bearer hush\\\"\"", "hush"),
            ("\"command\": \"server --token hush --port 80\"", "hush"),
            ("command = \"\"\"\nAPI_KEY=hush run\n\"\"\"", "hush"),
            ("tokens = [\"hush\", \"b\"]", "hush"),
            ("password: hush, now", "now"),
            ("password = \"\"\"\nhush\n\"\"\"", "hush"),
            ("x = \"eyJhbGciOiJIUzI1NiJ9.e30.abc\"", "eyJhbG"),
            ("export API_KEY=hush", "hush"),
        ] {
            let (masked, count) = mask_as(text, false);
            assert!(!masked.contains(gone) && count > 0, "{masked}");
        }
        for text in ["command = \"echo $API_TOKEN --max-tokens 4096 && test -n author:me\"", "prompt = \"Review auth: the login page\"", "max_output_tokens = 4096", "{\"env\":{\"MAX_TOKENS\":\"64000\"}}", "token = \"${GITHUB_TOKEN}\"", "auth: true", "url = \"https://example.com/a:b@c\"", "model = \"gpt\" # the author's choice"] {
            assert_eq!(mask_as(text, false), (text.to_string(), 0));
        }
        // Sentences are not settings, but a key in them is still hidden.
        assert_eq!(mask("CLAUDE.md", "Auth: use the CLI's login. Don't log tokens: they leak.").1, 0);
        assert_eq!(mask("CLAUDE.md", "Set API_KEY=hush and go.").0, "Set API_KEY=•••• and go.");
        assert_eq!(mask("CLAUDE.md", "Set `password: \"hush\"`").0, "Set `password: \"••••\"`");
    }

    #[test]
    fn two_changes_at_once_both_stay() {
        let home = scratch("both");
        let backups = home.join("backups");
        write(&home, ".claude/settings.json", "{}");
        std::thread::scope(|scope| {
            for (key, value) in [("model", "opus"), ("effortLevel", "high"), ("permissions.defaultMode", "plan")] {
                let (home, backups) = (&home, &backups);
                scope.spawn(move || write_setting("claude", "global", home, key, &value.into(), backups).unwrap());
            }
        });
        assert_eq!(read_settings("claude", &home).unwrap().len(), 3);
        assert_eq!(fs::read_dir(&backups).unwrap().count(), 3);
    }

    #[test]
    fn one_setting_changes_and_the_rest_of_the_file_stays() {
        let home = scratch("set");
        let backups = home.join("backups");
        write(&home, ".codex/config.toml", "# mine\nmodel = \"a\" # keep me\n\n[mcp.x]\ncommand = \"y\"\n");
        write_setting("codex", "global", &home, "model", &"b".into(), &backups).unwrap();
        write_setting("codex", "global", &home, "sandbox_mode", &"read-only".into(), &backups).unwrap();
        assert_eq!(fs::read_to_string(home.join(".codex/config.toml")).unwrap(), "# mine\nmodel = \"b\" # keep me\nsandbox_mode = \"read-only\"\n\n[mcp.x]\ncommand = \"y\"\n");
        assert_eq!(fs::read_dir(&backups).unwrap().count(), 2);

        write(&home, ".claude/settings.json", "{\"hooks\":{\"z\":1},\"model\":\"opus\",\"a\":2}");
        write_setting("claude", "global", &home, "permissions.defaultMode", &"plan".into(), &backups).unwrap();
        write_setting("claude", "global", &home, "model", &serde_json::Value::Null, &backups).unwrap();
        let text = fs::read_to_string(home.join(".claude/settings.json")).unwrap();
        assert_eq!(serde_json::from_str::<serde_json::Value>(&text).unwrap(), serde_json::json!({"hooks":{"z":1},"a":2,"permissions":{"defaultMode":"plan"}}));
        assert!(text.find("hooks").unwrap() < text.find("\"a\"").unwrap());
        assert_eq!(read_settings("claude", &home).unwrap().get("permissions.defaultMode").unwrap(), "plan");

        // Only the listed settings, and a broken file is left alone.
        assert!(write_setting("claude", "global", &home, "hooks", &"x".into(), &backups).is_err());
        write(&home, ".claude/settings.json", "{ broken");
        assert!(write_setting("claude", "global", &home, "model", &"opus".into(), &backups).is_err());
        assert_eq!(fs::read_to_string(home.join(".claude/settings.json")).unwrap(), "{ broken");
        // A missing file is created by the first setting.
        let fresh = scratch("fresh");
        write_setting("claude", "project", &fresh, "model", &"sonnet".into(), &backups).unwrap();
        assert_eq!(read_settings("claude", &fresh).unwrap().get("model").unwrap(), "sonnet");
    }

    #[test]
    fn saving_refuses_a_stale_page_secrets_and_broken_syntax() {
        let home = scratch("save");
        let backups = home.join("backups");
        write(&home, ".claude/CLAUDE.md", "one");
        let next = save(&home, "global", ".claude/CLAUDE.md", "two", &revision(b"one"), &backups).unwrap();
        assert_eq!(next, revision(b"two"));
        assert!(save(&home, "global", ".claude/CLAUDE.md", "three", &revision(b"one"), &backups).unwrap_err().contains("changed since"));
        assert_eq!(fs::read_to_string(home.join(".claude/CLAUDE.md")).unwrap(), "two");
        write(&home, ".claude/settings.json", "{}");
        assert!(save(&home, "global", ".claude/settings.json", "{", &revision(b"{}"), &backups).unwrap_err().contains("not valid JSON"));
        let secret = "{\"api_key\": \"sk-abcdefghijklmnopqrst\"}";
        write(&home, ".claude/settings.json", secret);
        assert!(save(&home, "global", ".claude/settings.json", "{}", &revision(secret.as_bytes()), &backups).unwrap_err().contains("secret"));
        assert_eq!(fs::read_to_string(home.join(".claude/settings.json")).unwrap(), secret);
    }

    #[cfg(unix)]
    #[test]
    fn a_project_file_that_links_elsewhere_is_not_written() {
        let project = scratch("link");
        let outside = scratch("outside");
        write(&outside, "notes.md", "theirs");
        std::os::unix::fs::symlink(outside.join("notes.md"), project.join("CLAUDE.md")).unwrap();
        assert!(save(&project, "project", "CLAUDE.md", "mine", &revision(b"theirs"), &project.join("b")).unwrap_err().contains("outside this workspace"));
        assert_eq!(fs::read_to_string(outside.join("notes.md")).unwrap(), "theirs");
    }
}
