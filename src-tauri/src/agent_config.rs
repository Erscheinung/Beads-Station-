//! Read-only explorer for the agent CLIs' own configuration (Code-d2o.4).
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
//! - Nothing is written. Editing goes through the user's editor.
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
    std::env::var_os("HOME").map(PathBuf::from).filter(|p| p.is_absolute()).ok_or_else(|| "No home folder".to_string())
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
    let lower = key.to_ascii_lowercase();
    ["token", "secret", "password", "passwd", "apikey", "api_key", "api-key", "auth", "credential", "bearer", "private_key", "client_key", "cookie", "session_key"]
        .iter()
        .any(|word| lower.contains(word))
        // A key that only names a key binding or a keyboard, not a secret.
        && !lower.contains("keybinding")
}

/// Strings that look like provider keys, wherever they appear.
fn looks_like_key(value: &str) -> bool {
    let v = value.trim_matches(|c| c == '"' || c == '\'');
    let prefixed = ["sk-", "sk_", "ghp_", "gho_", "github_pat_", "xoxb-", "xoxp-", "AIza", "glpat-", "ya29."].iter().any(|p| v.starts_with(p));
    prefixed && v.len() >= 16
}

/// Mask secret values in JSON/TOML/YAML-ish text, line by line. Returns the text and how many values were masked.
pub(crate) fn mask(text: &str) -> (String, usize) {
    let mut count = 0;
    let mut out = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        let (body, newline) = match line.strip_suffix('\n') {
            Some(body) => (body, "\n"),
            None => (line, ""),
        };
        // `"key": "value"`, `key = "value"`, `KEY=value`, `key: value`
        let split = body.find(['=', ':']).filter(|&i| {
            let key = body[..i].trim().trim_matches(|c| c == '"' || c == '\'' || c == ',');
            !key.is_empty() && !key.contains(' ') && secret_key(key)
        });
        if let Some(i) = split {
            let value = body[i + 1..].trim();
            // Leave structure (objects, arrays, booleans, empty) alone; mask scalars.
            let scalar = !(value.is_empty() || value.starts_with('{') || value.starts_with('[') || value == "true" || value == "false" || value == "true," || value == "false," || value == "null" || value == "null,");
            if scalar {
                let comma = if value.ends_with(',') { "," } else { "" };
                out.push_str(&body[..=i]);
                out.push_str(" \"••••\"");
                out.push_str(comma);
                out.push_str(newline);
                count += 1;
                continue;
            }
        }
        // Key-looking strings anywhere else on the line.
        let mut masked_line = String::new();
        let mut changed = false;
        for word in body.split(|c: char| c == ' ' || c == '"' || c == '\'' || c == '=' || c == ',') {
            if looks_like_key(word) {
                changed = true;
                count += 1;
                masked_line = if masked_line.is_empty() { body.replace(word, "••••") } else { masked_line.replace(word, "••••") };
            }
        }
        out.push_str(if changed { &masked_line } else { body });
        out.push_str(newline);
    }
    (out, count)
}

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
        let (text, masked) = mask(&String::from_utf8_lossy(&bytes));
        Ok(ConfigFile { display: display(&path, &home), path: path.to_string_lossy().into_owned(), text, truncated: size > MAX_READ, masked })
    })
    .await
    .map_err(|e| e.to_string())?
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
        let (masked, count) = mask(text);
        assert!(!masked.contains("sk-ant-abcdefghijklmnop"), "{masked}");
        assert!(masked.contains("\"DEBUG\": \"1\""));
        assert!(masked.contains("\"model\": \"opus\""));
        assert!(count >= 2);
        let (toml, _) = mask("bearer_token = \"abc\"\nmodel = \"gpt\"\n");
        assert_eq!(toml, "bearer_token = \"••••\"\nmodel = \"gpt\"\n");
        let (inline, n) = mask("args = [\"--key\", \"ghp_0123456789abcdefghij\"]\n");
        assert!(!inline.contains("ghp_0123456789abcdefghij") && n == 1, "{inline}");
        // Structure is kept: an object under a secret-sounding key is not replaced.
        let (nested, _) = mask("\"auth\": {\n");
        assert_eq!(nested, "\"auth\": {\n");
    }
}
