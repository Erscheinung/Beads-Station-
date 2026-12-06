//! Optional Todoist handoff (Code-r5t.6). Off unless the page's setting is on, and
//! it only ever acts on an explicit Send click in the draft dialog.
//!
//! The token never leaves this module: the page learns `{configured, source,
//! problem}` and nothing else. It is read at the moment of a request, sent in an
//! in-process HTTPS header (never argv, env or a log line), and never returned.
//!
//! Token sources, in order:
//! 1. The user's own `omarchy-todoist-today` file at `$XDG_CONFIG_HOME/todoist/omarchy-token`
//!    or `~/.config/todoist/omarchy-token`. Refused when group/world accessible.
//! 2. A token pasted in Settings: macOS Keychain (through `security -i`, so the secret
//!    travels on stdin), or a 0600 file in the app's config folder elsewhere.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;

const API_ROOT: &str = "https://api.todoist.com/api/v1";
const TIMEOUT: Duration = Duration::from_secs(15);
const KEYCHAIN_SERVICE: &str = "ai.beads-station.todoist";
const MAX_PAGES: usize = 20;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TokenStatus {
    pub configured: bool,
    /// `omarchy-file`, `keychain` or `file`.
    pub source: Option<&'static str>,
    pub problem: Option<String>,
}

impl TokenStatus {
    fn none() -> Self { Self { configured: false, source: None, problem: None } }
    fn problem(source: &'static str, text: &str) -> Self { Self { configured: false, source: Some(source), problem: Some(text.to_string()) } }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Resolved {
    pub token: Option<String>,
    pub status: TokenStatus,
}

/// Where the optional stored (pasted) token lives. A trait keeps the Keychain out of tests.
pub trait Stored {
    fn read(&self) -> Result<Option<String>, String>;
    fn source(&self) -> &'static str;
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").filter(|h| !h.is_empty()).map(PathBuf::from)
}

pub fn omarchy_token_path(home: Option<&Path>, xdg: Option<&Path>) -> Option<PathBuf> {
    if let Some(x) = xdg.filter(|x| x.is_absolute()) {
        return Some(x.join("todoist/omarchy-token"));
    }
    home.map(|h| h.join(".config/todoist/omarchy-token"))
}

/// Only characters Todoist tokens use. Rejects anything that could break a header or a `security -i` line.
pub fn valid_token(token: &str) -> bool {
    !token.is_empty() && token.len() <= 200 && token.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

#[cfg(unix)]
fn too_open(path: &Path) -> Result<bool, String> {
    use std::os::unix::fs::PermissionsExt;
    let mode = std::fs::metadata(path).map_err(|e| e.kind().to_string())?.permissions().mode();
    Ok(mode & 0o077 != 0)
}
#[cfg(not(unix))]
fn too_open(_path: &Path) -> Result<bool, String> { Ok(false) }

/// Resolve the token for a request. The omarchy file wins; the stored token is the fallback.
pub fn resolve_token(omarchy: Option<&Path>, stored: &dyn Stored) -> Resolved {
    if let Some(path) = omarchy.filter(|p| p.exists()) {
        return match too_open(path) {
            Ok(true) => Resolved { token: None, status: TokenStatus::problem("omarchy-file", "The Todoist token file is readable by other users. Run chmod 600 on it, then try again.") },
            Err(_) => Resolved { token: None, status: TokenStatus::problem("omarchy-file", "The Todoist token file could not be read.") },
            Ok(false) => match std::fs::read_to_string(path).map(|t| t.trim().to_string()) {
                Ok(t) if valid_token(&t) => Resolved { token: Some(t), status: TokenStatus { configured: true, source: Some("omarchy-file"), problem: None } },
                Ok(_) => Resolved { token: None, status: TokenStatus::problem("omarchy-file", "The Todoist token file is empty or not a token.") },
                Err(_) => Resolved { token: None, status: TokenStatus::problem("omarchy-file", "The Todoist token file could not be read.") },
            },
        };
    }
    match stored.read() {
        Ok(Some(t)) if valid_token(&t) => Resolved { token: Some(t), status: TokenStatus { configured: true, source: Some(stored.source()), problem: None } },
        Ok(_) => Resolved { token: None, status: TokenStatus::none() },
        Err(_) => Resolved { token: None, status: TokenStatus::problem(stored.source(), "The saved token could not be read.") },
    }
}

// ---------- stored token backends ----------

#[cfg(target_os = "macos")]
struct Keychain;

#[cfg(target_os = "macos")]
impl Keychain {
    fn write(token: &str) -> Result<(), String> {
        use std::io::Write;
        use std::process::{Command, Stdio};
        // `security -i` reads commands from stdin, so the secret is never in argv. The token is
        // validated to a safe alphabet, so it needs no quoting.
        let mut child = Command::new("/usr/bin/security").arg("-i").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_| "Could not run the security tool.".to_string())?;
        let line = format!("add-generic-password -U -s {KEYCHAIN_SERVICE} -a default -w {token}\n");
        child.stdin.take().ok_or("Could not write to the security tool.")?.write_all(line.as_bytes()).map_err(|_| "Could not write to the security tool.".to_string())?;
        let status = child.wait().map_err(|_| "The security tool did not finish.".to_string())?;
        if status.success() { Ok(()) } else { Err("The Keychain refused the token.".into()) }
    }
    fn delete() {
        let _ = std::process::Command::new("/usr/bin/security").args(["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", "default"]).output();
    }
}

#[cfg(target_os = "macos")]
impl Stored for Keychain {
    fn source(&self) -> &'static str { "keychain" }
    fn read(&self) -> Result<Option<String>, String> {
        let out = std::process::Command::new("/usr/bin/security").args(["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", "default", "-w"]).output().map_err(|e| e.to_string())?;
        if !out.status.success() { return Ok(None) }
        Ok(Some(String::from_utf8_lossy(&out.stdout).trim().to_string()))
    }
}

/// 0600 file in the app's config folder (Linux and Windows).
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub struct FileStore(pub PathBuf);

impl Stored for FileStore {
    fn source(&self) -> &'static str { "file" }
    fn read(&self) -> Result<Option<String>, String> {
        if !self.0.exists() { return Ok(None) }
        if too_open(&self.0)? { return Err("open permissions".into()) }
        std::fs::read_to_string(&self.0).map(|t| Some(t.trim().to_string())).map_err(|e| e.to_string())
    }
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
impl FileStore {
    pub fn write(&self, token: &str) -> Result<(), String> {
        if let Some(parent) = self.0.parent() { std::fs::create_dir_all(parent).map_err(|e| e.to_string())? }
        #[cfg(unix)]
        {
            use std::io::Write;
            use std::os::unix::fs::OpenOptionsExt;
            let mut file = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&self.0).map_err(|e| e.to_string())?;
            file.write_all(token.as_bytes()).map_err(|e| e.to_string())
        }
        #[cfg(not(unix))]
        { std::fs::write(&self.0, token).map_err(|e| e.to_string()) }
    }
    pub fn delete(&self) { let _ = std::fs::remove_file(&self.0); }
}

#[cfg(not(target_os = "macos"))]
fn app_file_store() -> FileStore {
    let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .or_else(|| home_dir().map(|h| h.join(".config")))
        .unwrap_or_else(|| PathBuf::from("."));
    FileStore(base.join("beads-station/todoist-token"))
}

fn resolve_here() -> Resolved {
    let xdg = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from);
    let home = home_dir();
    let omarchy = omarchy_token_path(home.as_deref(), xdg.as_deref());
    #[cfg(target_os = "macos")]
    { resolve_token(omarchy.as_deref(), &Keychain) }
    #[cfg(not(target_os = "macos"))]
    { resolve_token(omarchy.as_deref(), &app_file_store()) }
}

// ---------- request building and parsing ----------

#[derive(Deserialize, Debug, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct TaskDraft {
    pub content: String,
    #[serde(default)]
    pub description: String,
    pub project_id: Option<String>,
    pub section_id: Option<String>,
    /// Todoist's own scale: 1 normal … 4 urgent.
    pub priority: Option<u8>,
    #[serde(default)]
    pub labels: Vec<String>,
}

/// The JSON body for `POST /tasks`. Holds no credential.
pub fn build_task_body(draft: &TaskDraft) -> Result<Value, String> {
    let content = draft.content.trim();
    if content.is_empty() { return Err("The task needs a title.".into()) }
    if content.chars().count() > 500 { return Err("The title is too long (500 characters at most).".into()) }
    if draft.description.chars().count() > 16_000 { return Err("The description is too long (16,000 characters at most).".into()) }
    let mut body = json!({ "content": content, "description": draft.description });
    let map = body.as_object_mut().expect("object");
    // A section implies its project; send the section alone so the two can never disagree.
    match (draft.section_id.as_deref().filter(|s| !s.is_empty()), draft.project_id.as_deref().filter(|s| !s.is_empty())) {
        (Some(section), _) => { map.insert("section_id".into(), json!(section)); }
        (None, Some(project)) => { map.insert("project_id".into(), json!(project)); }
        _ => {}
    }
    if let Some(p) = draft.priority { if (1..=4).contains(&p) { map.insert("priority".into(), json!(p)); } }
    let labels: Vec<&String> = draft.labels.iter().filter(|l| !l.trim().is_empty()).collect();
    if !labels.is_empty() { map.insert("labels".into(), json!(labels)); }
    Ok(body)
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Named { pub id: String, pub name: String }

/// One page of `{results: [{id, name}], next_cursor}`.
pub fn parse_page(value: &Value) -> (Vec<Named>, Option<String>) {
    let items = value.get("results").and_then(Value::as_array).map(|rows| {
        rows.iter().filter_map(|row| Some(Named { id: row.get("id")?.as_str()?.to_string(), name: row.get("name")?.as_str()?.to_string() })).collect()
    }).unwrap_or_default();
    let cursor = value.get("next_cursor").and_then(Value::as_str).filter(|c| !c.is_empty()).map(str::to_string);
    (items, cursor)
}

/// Follow `next_cursor` until it ends (bounded).
pub fn collect_pages(mut fetch: impl FnMut(Option<&str>) -> Result<Value, String>) -> Result<Vec<Named>, String> {
    let mut all = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..MAX_PAGES {
        let (items, next) = parse_page(&fetch(cursor.as_deref())?);
        all.extend(items);
        match next { Some(n) => cursor = Some(n), None => break }
    }
    Ok(all)
}

fn plain_error(error: ureq::Error) -> String {
    match error {
        ureq::Error::Status(401 | 403, _) => "Todoist did not accept the token. Check it in Settings.".into(),
        ureq::Error::Status(429, _) => "Todoist is rate limiting requests. Try again in a minute.".into(),
        ureq::Error::Status(code, _) if code >= 500 => "Todoist is having trouble. Try again shortly.".into(),
        ureq::Error::Status(code, _) => format!("Todoist refused the request ({code})."),
        ureq::Error::Transport(_) => "Could not reach Todoist. Check the connection.".into(),
    }
}

fn token_or_error() -> Result<String, String> {
    let resolved = resolve_here();
    resolved.token.ok_or_else(|| resolved.status.problem.unwrap_or_else(|| "No Todoist token is set. Add one in Settings.".into()))
}

fn agent() -> ureq::Agent { ureq::AgentBuilder::new().timeout(TIMEOUT).build() }

fn get(token: &str, path: &str, query: &[(&str, &str)]) -> Result<Value, String> {
    let mut request = agent().get(&format!("{API_ROOT}/{path}")).set("Authorization", &format!("Bearer {token}"));
    for (k, v) in query { request = request.query(k, v) }
    request.call().map_err(plain_error)?.into_json().map_err(|_| "Todoist sent an answer that could not be read.".to_string())
}

fn list(token: &str, path: &str, extra: &[(&str, &str)]) -> Result<Vec<Named>, String> {
    collect_pages(|cursor| {
        let mut query: Vec<(&str, &str)> = vec![("limit", "200")];
        query.extend_from_slice(extra);
        if let Some(c) = cursor { query.push(("cursor", c)) }
        get(token, path, &query)
    })
}

// ---------- commands ----------

#[tauri::command]
pub async fn todoist_status() -> Result<TokenStatus, String> {
    tauri::async_runtime::spawn_blocking(|| resolve_here().status).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn todoist_set_token(token: String) -> Result<TokenStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let token = token.trim().to_string();
        if !valid_token(&token) { return Err("That does not look like a Todoist token.".to_string()) }
        #[cfg(target_os = "macos")]
        Keychain::write(&token)?;
        #[cfg(not(target_os = "macos"))]
        app_file_store().write(&token)?;
        Ok(resolve_here().status)
    }).await.map_err(|e| e.to_string())?
}

/// Removes only the token this app saved; the user's own omarchy file is never touched.
#[tauri::command]
pub async fn todoist_remove_token() -> Result<TokenStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "macos")]
        Keychain::delete();
        #[cfg(not(target_os = "macos"))]
        app_file_store().delete();
        resolve_here().status
    }).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn todoist_projects() -> Result<Vec<Named>, String> {
    tauri::async_runtime::spawn_blocking(|| list(&token_or_error()?, "projects", &[])).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn todoist_sections(project_id: String) -> Result<Vec<Named>, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { return Err("Invalid project.".into()) }
    tauri::async_runtime::spawn_blocking(move || list(&token_or_error()?, "sections", &[("project_id", project_id.as_str())])).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct CreatedTask { pub id: String, pub url: String }

/// Posts one task. Called only from the dialog's Send button.
#[tauri::command]
pub async fn todoist_create_task(draft: TaskDraft) -> Result<CreatedTask, String> {
    let body = build_task_body(&draft)?;
    tauri::async_runtime::spawn_blocking(move || {
        let token = token_or_error()?;
        let created: Value = agent().post(&format!("{API_ROOT}/tasks")).set("Authorization", &format!("Bearer {token}")).send_json(body).map_err(plain_error)?
            .into_json().map_err(|_| "Todoist sent an answer that could not be read.".to_string())?;
        let id = created.get("id").and_then(Value::as_str).ok_or("Todoist did not return the new task.")?.to_string();
        Ok(CreatedTask { url: format!("https://app.todoist.com/app/task/{id}"), id })
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct Fake(Result<Option<String>, String>);
    impl Stored for Fake {
        fn read(&self) -> Result<Option<String>, String> { self.0.clone() }
        fn source(&self) -> &'static str { "keychain" }
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bs-todoist-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn path_prefers_xdg_then_home() {
        let home = Path::new("/h");
        assert_eq!(omarchy_token_path(Some(home), Some(Path::new("/x"))), Some(PathBuf::from("/x/todoist/omarchy-token")));
        assert_eq!(omarchy_token_path(Some(home), None), Some(PathBuf::from("/h/.config/todoist/omarchy-token")));
        assert_eq!(omarchy_token_path(Some(home), Some(Path::new("rel"))), Some(PathBuf::from("/h/.config/todoist/omarchy-token")));
        assert_eq!(omarchy_token_path(None, None), None);
    }

    #[cfg(unix)]
    fn write_mode(path: &Path, text: &str, mode: u32) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn omarchy_file_wins_when_private() {
        let dir = temp("private");
        let file = dir.join("todoist/omarchy-token");
        write_mode(&file, "fake-token_1\n", 0o600);
        let r = resolve_token(Some(&file), &Fake(Ok(Some("other".into()))));
        assert_eq!(r.token.as_deref(), Some("fake-token_1"));
        assert_eq!(r.status, TokenStatus { configured: true, source: Some("omarchy-file"), problem: None });
        std::fs::remove_dir_all(dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn open_permissions_are_refused_without_falling_back() {
        let dir = temp("open");
        let file = dir.join("todoist/omarchy-token");
        write_mode(&file, "fake-token", 0o644);
        let r = resolve_token(Some(&file), &Fake(Ok(Some("other".into()))));
        assert!(r.token.is_none());
        assert!(!r.status.configured);
        assert_eq!(r.status.source, Some("omarchy-file"));
        assert!(r.status.problem.unwrap().contains("chmod 600"));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn falls_back_to_stored_token() {
        let dir = temp("missing");
        let missing = dir.join("nope");
        let r = resolve_token(Some(&missing), &Fake(Ok(Some("pasted-1".into()))));
        assert_eq!(r.token.as_deref(), Some("pasted-1"));
        assert_eq!(r.status.source, Some("keychain"));
        assert_eq!(resolve_token(None, &Fake(Ok(None))).status, TokenStatus { configured: false, source: None, problem: None });
        assert!(resolve_token(None, &Fake(Err("x".into()))).status.problem.is_some());
        std::fs::remove_dir_all(dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn file_store_round_trips_with_private_mode() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp("store");
        let store = FileStore(dir.join("a/token"));
        assert_eq!(store.read().unwrap(), None);
        store.write("abc-123").unwrap();
        assert_eq!(std::fs::metadata(&store.0).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(store.read().unwrap().as_deref(), Some("abc-123"));
        store.delete();
        assert_eq!(store.read().unwrap(), None);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn token_alphabet_is_strict() {
        assert!(valid_token("abc123-_."));
        for bad in ["", "a b", "a\nb", "a;b", "a'b", "a\"b"] { assert!(!valid_token(bad), "{bad:?}") }
    }

    #[test]
    fn body_has_no_credential_and_section_wins() {
        let draft = TaskDraft { content: "  Title ".into(), description: "d".into(), project_id: Some("p1".into()), section_id: Some("s1".into()), priority: Some(4), labels: vec!["a".into(), " ".into()] };
        let body = build_task_body(&draft).unwrap();
        assert_eq!(body, json!({ "content": "Title", "description": "d", "section_id": "s1", "priority": 4, "labels": ["a"] }));
        let text = body.to_string().to_lowercase();
        assert!(!text.contains("authorization") && !text.contains("bearer") && !text.contains("token"));
        let only_project = build_task_body(&TaskDraft { content: "t".into(), project_id: Some("p1".into()), priority: Some(9), ..Default::default() }).unwrap();
        assert_eq!(only_project, json!({ "content": "t", "description": "", "project_id": "p1" }));
        assert!(build_task_body(&TaskDraft { content: "  ".into(), ..Default::default() }).is_err());
    }

    #[test]
    fn pagination_follows_cursors() {
        let pages = vec![
            json!({ "results": [{ "id": "1", "name": "Inbox" }, { "id": 2, "name": "bad id type" }], "next_cursor": "c2" }),
            json!({ "results": [{ "id": "3", "name": "Work" }], "next_cursor": null }),
        ];
        let seen = RefCell::new(Vec::new());
        let all = collect_pages(|cursor| {
            seen.borrow_mut().push(cursor.map(str::to_string));
            Ok(pages[seen.borrow().len() - 1].clone())
        }).unwrap();
        assert_eq!(all.iter().map(|n| n.name.as_str()).collect::<Vec<_>>(), ["Inbox", "Work"]);
        assert_eq!(*seen.borrow(), vec![None, Some("c2".to_string())]);
        assert_eq!(parse_page(&json!({})), (vec![], None));
    }

    #[test]
    fn pagination_is_bounded_and_propagates_errors() {
        let n = RefCell::new(0);
        let all = collect_pages(|_| { *n.borrow_mut() += 1; Ok(json!({ "results": [], "next_cursor": "again" })) }).unwrap();
        assert!(all.is_empty());
        assert_eq!(*n.borrow(), MAX_PAGES);
        assert!(collect_pages(|_| Err("boom".into())).is_err());
    }
}
