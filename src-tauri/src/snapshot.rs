//! Per-prompt snapshots for the Designer Session (Code-d2o.8), ported from the
//! owner's Napkin app (MIT, `Napkin-Claude/src-tauri/src/snapshot.rs`).
//!
//! Before each prompt the Session submits, the workspace's files are written
//! into a private "shadow" git store in the app's data folder. The timeline of
//! those snapshots lets the user see what each prompt changed, erase a
//! prompt's work (put the files back as they were before it) or fold earlier
//! prompts into one checkpoint. The user's own `.git`, index, branches and
//! stash are never read or written: every git call here runs with its own
//! GIT_DIR, GIT_INDEX_FILE and work tree, and hooks are disabled.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::Manager;

/// Generated and vendored folders that are never snapshotted (on top of the project's .gitignore).
const EXCLUDES: &str = "\
# beads station shadow store: default excludes
.git/
.beads/
node_modules/
bower_components/
target/
.venv/
venv/
__pycache__/
*.pyc
.next/
.nuxt/
.svelte-kit/
.turbo/
.cache/
.parcel-cache/
.gradle/
DerivedData/
Pods/
dist/
build/
.DS_Store
";

/// More files than this on the first snapshot means "probably not a project": no snapshots.
pub const MAX_FILES: usize = 50_000;
const MAX_ENTRIES: usize = 200;
const LABEL_CHARS: usize = 160;

pub fn fnv1a(s: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct FileChange {
    pub path: String,
    /// A added, M modified, D deleted, T type change
    pub status: String,
    pub added: Option<u32>,
    pub removed: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// The snapshot commit in the shadow store.
    pub id: String,
    /// The prompt it was taken before, clipped; or what made it ("before erase").
    pub label: String,
    pub at: u64,
    /// Folded into a later checkpoint: hidden from the timeline but kept.
    #[serde(default)]
    pub folded: bool,
    /// A safety snapshot taken before an erase, not before a prompt.
    #[serde(default)]
    pub safety: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EraseReport {
    pub safety: String,
    pub restored: usize,
    pub removed: usize,
}

pub struct Shadow {
    git_dir: PathBuf,
    work: PathBuf,
    index: PathBuf,
    timeline: PathBuf,
}

impl Shadow {
    pub fn new(store: &Path, project: &Path) -> Shadow {
        let key = project.display().to_string();
        let base = project.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "root".into());
        let base: String = base.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
        let dir = store.join(format!("{base}-{}", &fnv1a(&key)[..10]));
        Shadow { git_dir: dir.join("store.git"), work: project.to_path_buf(), index: dir.join("index"), timeline: dir.join("timeline.json") }
    }

    fn cmd(&self) -> Command {
        let mut c = Command::new("git");
        c.env("GIT_DIR", &self.git_dir)
            .env("GIT_WORK_TREE", &self.work)
            .env("GIT_INDEX_FILE", &self.index)
            .env("GIT_LITERAL_PATHSPECS", "1")
            .env("GIT_AUTHOR_NAME", "beads-station")
            .env("GIT_AUTHOR_EMAIL", "snapshots@localhost")
            .env("GIT_COMMITTER_NAME", "beads-station")
            .env("GIT_COMMITTER_EMAIL", "snapshots@localhost")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env_remove("GIT_OBJECT_DIRECTORY")
            .env_remove("GIT_ALTERNATE_OBJECT_DIRECTORIES")
            .current_dir(&self.work)
            .args(["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "core.quotepath=false", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "gc.auto=0", "-c", "advice.addEmbeddedRepo=false"]);
        c
    }

    fn run(&self, args: &[&str]) -> Result<String, String> {
        self.run_input(args, None)
    }

    fn run_input(&self, args: &[&str], input: Option<&[u8]>) -> Result<String, String> {
        let mut child = self
            .cmd()
            .args(args)
            .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("git: {e}"))?;
        if let Some(data) = input {
            let mut stdin = child.stdin.take().ok_or("no stdin")?;
            let data = data.to_vec();
            std::thread::spawn(move || { let _ = stdin.write_all(&data); });
        }
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).into_owned())
        } else {
            Err(format!("git {}: {}", args.first().unwrap_or(&""), String::from_utf8_lossy(&out.stderr).trim()))
        }
    }

    pub fn ensure(&self) -> Result<(), String> {
        if self.git_dir.join("HEAD").exists() {
            return Ok(());
        }
        std::fs::create_dir_all(&self.git_dir).map_err(|e| e.to_string())?;
        let ok = Command::new("git").args(["init", "--quiet", "--bare"]).arg(&self.git_dir).stdout(Stdio::null()).stderr(Stdio::null()).status().map_err(|e| format!("git init: {e}"))?;
        if !ok.success() {
            return Err("git init failed".into());
        }
        self.run(&["config", "core.bare", "false"])?;
        std::fs::create_dir_all(self.git_dir.join("info")).map_err(|e| e.to_string())?;
        std::fs::write(self.git_dir.join("info").join("exclude"), EXCLUDES).map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Files the first snapshot would pick up, stopping early past `cap`.
    pub fn count_files_capped(&self, cap: usize) -> Result<usize, String> {
        let mut child = self.cmd().args(["ls-files", "--others", "--cached", "--exclude-standard", "-z"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
        let mut out = child.stdout.take().ok_or("no output")?;
        let mut buf = [0u8; 64 * 1024];
        let mut n = 0usize;
        loop {
            match out.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(k) => {
                    n += buf[..k].iter().filter(|b| **b == 0).count();
                    if n > cap { let _ = child.kill(); break; }
                }
            }
        }
        let _ = child.wait();
        Ok(n)
    }

    /// Stage the whole work tree into the private index; return the tree id.
    pub fn write_tree(&self) -> Result<String, String> {
        self.run(&["add", "--all", "--ignore-errors", "--", "."])
            .or_else(|e| if e.contains("unable to index") || e.contains("Permission denied") { Ok(String::new()) } else { Err(e) })?;
        Ok(self.run(&["write-tree"])?.trim().to_string())
    }

    fn commit(&self, label: &str) -> Result<String, String> {
        let tree = self.write_tree()?;
        let commit = self.run(&["commit-tree", &tree, "-m", label])?.trim().to_string();
        // A ref keeps the commit from being collected.
        self.run(&["update-ref", &format!("refs/bs/snap/{commit}"), &commit])?;
        Ok(commit)
    }

    pub fn load(&self) -> Vec<Entry> {
        std::fs::read_to_string(&self.timeline).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
    }

    fn save(&self, entries: &[Entry]) -> Result<(), String> {
        let text = serde_json::to_string(entries).map_err(|e| e.to_string())?;
        std::fs::write(&self.timeline, text).map_err(|e| e.to_string())
    }

    /// Snapshot before a prompt. None when the folder is too big to snapshot.
    pub fn take(&self, label: &str, now: u64) -> Result<Option<Entry>, String> {
        let first = !self.git_dir.join("HEAD").exists();
        self.ensure()?;
        if first && self.count_files_capped(MAX_FILES)? > MAX_FILES {
            return Ok(None);
        }
        let label: String = label.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(LABEL_CHARS).collect();
        let id = self.commit(&label)?;
        let mut entries = self.load();
        // The same tree twice in a row (nothing changed between prompts) is still a separate prompt.
        entries.push(Entry { id, label, at: now, folded: false, safety: false });
        if entries.len() > MAX_ENTRIES {
            let drop = entries.len() - MAX_ENTRIES;
            entries.drain(..drop);
        }
        self.save(&entries)?;
        Ok(entries.last().cloned())
    }

    /// What changed from `from` to `to` ("current" means the files as they are now).
    pub fn changes(&self, from: &str, to: &str) -> Result<Vec<FileChange>, String> {
        let to = if to == "current" { self.write_tree()? } else { to.to_string() };
        let status = self.run(&["diff-tree", "-r", "--no-renames", "--name-status", "-z", from, &to])?;
        let numstat = self.run(&["diff-tree", "-r", "--no-renames", "--numstat", "-z", from, &to])?;
        let mut map: BTreeMap<String, FileChange> = BTreeMap::new();
        let mut it = status.split('\0').filter(|s| !s.is_empty());
        while let (Some(st), Some(path)) = (it.next(), it.next()) {
            map.insert(path.to_string(), FileChange { path: path.to_string(), status: st[..1].to_string(), added: None, removed: None });
        }
        for rec in numstat.split('\0').filter(|s| !s.is_empty()) {
            let mut parts = rec.splitn(3, '\t');
            if let (Some(a), Some(r), Some(p)) = (parts.next(), parts.next(), parts.next()) {
                if let Some(fc) = map.get_mut(p) { fc.added = a.parse().ok(); fc.removed = r.parse().ok(); }
            }
        }
        Ok(map.into_values().collect())
    }

    /// Put the files back as they were in snapshot `id`. A safety snapshot is taken first, so an erase can itself be undone.
    pub fn erase_to(&self, id: &str, now: u64) -> Result<EraseReport, String> {
        let mut entries = self.load();
        if !entries.iter().any(|e| e.id == id) {
            return Err("That snapshot is not in this workspace's timeline".into());
        }
        let label = format!("before erasing back to “{}”", entries.iter().find(|e| e.id == id).map(|e| e.label.chars().take(40).collect::<String>()).unwrap_or_default());
        let safety = self.commit(&label)?;
        let changes = self.changes(id, &safety)?;
        let mut removed = 0;
        let mut restored = 0;
        let mut to_checkout: Vec<u8> = Vec::new();
        for change in &changes {
            if change.status == "A" {
                let full = self.work.join(&change.path);
                if std::fs::remove_file(&full).is_ok() {
                    removed += 1;
                    self.prune_empty_dirs(full.parent());
                }
            } else {
                to_checkout.extend_from_slice(change.path.as_bytes());
                to_checkout.push(0);
                restored += 1;
            }
        }
        if !to_checkout.is_empty() {
            self.run_input(&["checkout", id, "--pathspec-from-file=-", "--pathspec-file-nul"], Some(&to_checkout))?;
        }
        entries.push(Entry { id: safety.clone(), label, at: now, folded: false, safety: true });
        self.save(&entries)?;
        Ok(EraseReport { safety, restored, removed })
    }

    /// Fold every prompt before `id` into one checkpoint: hidden in the timeline, still in the store.
    pub fn fold_before(&self, id: &str) -> Result<Vec<Entry>, String> {
        let mut entries = self.load();
        let at = entries.iter().position(|e| e.id == id).ok_or("That snapshot is not in this workspace's timeline")?;
        for entry in entries.iter_mut().take(at) {
            entry.folded = true;
        }
        self.save(&entries)?;
        Ok(entries)
    }

    fn prune_empty_dirs(&self, mut dir: Option<&Path>) {
        while let Some(d) = dir {
            if d == self.work || !d.starts_with(&self.work) || std::fs::remove_dir(d).is_err() {
                break;
            }
            dir = d.parent();
        }
    }
}

fn shadow(app: &tauri::AppHandle, workspace: &str) -> Result<Shadow, String> {
    let project = PathBuf::from(workspace);
    if !project.is_absolute() || !project.is_dir() {
        return Err("The workspace folder is not available".into());
    }
    let store = app.path().app_data_dir().map_err(|e| format!("app data directory: {e}"))?.join("snapshots");
    Ok(Shadow::new(&store, &project))
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn valid_id(id: &str) -> bool {
    id.len() >= 7 && id.len() <= 64 && id.chars().all(|c| c.is_ascii_hexdigit())
}

#[tauri::command]
pub async fn snapshot_take(app: tauri::AppHandle, workspace: String, label: String) -> Result<Option<Entry>, String> {
    let shadow = shadow(&app, &workspace)?;
    tauri::async_runtime::spawn_blocking(move || shadow.take(&label, now_ms())).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn snapshot_list(app: tauri::AppHandle, workspace: String) -> Result<Vec<Entry>, String> {
    Ok(shadow(&app, &workspace)?.load())
}

#[tauri::command]
pub async fn snapshot_changes(app: tauri::AppHandle, workspace: String, from: String, to: String) -> Result<Vec<FileChange>, String> {
    if !valid_id(&from) || !(to == "current" || valid_id(&to)) {
        return Err("Unknown snapshot".into());
    }
    let shadow = shadow(&app, &workspace)?;
    tauri::async_runtime::spawn_blocking(move || shadow.changes(&from, &to)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn snapshot_erase(app: tauri::AppHandle, workspace: String, id: String) -> Result<EraseReport, String> {
    if !valid_id(&id) { return Err("Unknown snapshot".into()) }
    let shadow = shadow(&app, &workspace)?;
    tauri::async_runtime::spawn_blocking(move || shadow.erase_to(&id, now_ms())).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn snapshot_fold(app: tauri::AppHandle, workspace: String, id: String) -> Result<Vec<Entry>, String> {
    if !valid_id(&id) { return Err("Unknown snapshot".into()) }
    shadow(&app, &workspace)?.fold_before(&id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bs-snap-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn snapshot_changes_erase_and_fold_roundtrip() {
        let base = tmp("roundtrip");
        let work = base.join("app");
        let store = base.join("store");
        fs::create_dir_all(work.join("src")).unwrap();
        fs::write(work.join("src/a.txt"), "one\n").unwrap();
        fs::write(work.join("keep.txt"), "keep\n").unwrap();
        let shadow = Shadow::new(&store, &work);

        let first = shadow.take("make a two", 1).unwrap().unwrap();
        // The "agent" edits a file, adds one and deletes one.
        fs::write(work.join("src/a.txt"), "one\ntwo\n").unwrap();
        fs::write(work.join("src/new.txt"), "new\n").unwrap();
        fs::remove_file(work.join("keep.txt")).unwrap();
        let changes = shadow.changes(&first.id, "current").unwrap();
        let summary: Vec<(String, String)> = changes.iter().map(|c| (c.path.clone(), c.status.clone())).collect();
        assert_eq!(summary, vec![("keep.txt".into(), "D".into()), ("src/a.txt".into(), "M".into()), ("src/new.txt".into(), "A".into())]);

        let second = shadow.take("now three", 2).unwrap().unwrap();
        assert_eq!(shadow.load().len(), 2);

        // Erase back to before the first prompt.
        let report = shadow.erase_to(&first.id, 3).unwrap();
        assert_eq!((report.restored, report.removed), (2, 1));
        assert_eq!(fs::read_to_string(work.join("src/a.txt")).unwrap(), "one\n");
        assert_eq!(fs::read_to_string(work.join("keep.txt")).unwrap(), "keep\n");
        assert!(!work.join("src/new.txt").exists());
        let entries = shadow.load();
        assert!(entries.last().unwrap().safety);

        // The erase itself can be undone from its safety snapshot.
        shadow.erase_to(&report.safety, 4).unwrap();
        assert!(work.join("src/new.txt").exists());

        let folded = shadow.fold_before(&second.id).unwrap();
        assert!(folded[0].folded && !folded[1].folded);
        assert!(shadow.erase_to("deadbeef", 5).is_err());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn never_touches_the_users_own_git() {
        let base = tmp("own-git");
        let work = base.join("app");
        fs::create_dir_all(&work).unwrap();
        let git = |args: &[&str]| Command::new("git").arg("-C").arg(&work).args(args).output().unwrap();
        assert!(git(&["init", "-q", "-b", "main"]).status.success());
        fs::write(work.join("a.txt"), "x\n").unwrap();
        let shadow = Shadow::new(&base.join("store"), &work);
        shadow.take("first", 1).unwrap().unwrap();
        fs::write(work.join("a.txt"), "y\n").unwrap();
        shadow.take("second", 2).unwrap().unwrap();
        // The user's repository still has no commits and nothing staged.
        assert!(!git(&["rev-parse", "--verify", "-q", "HEAD"]).status.success());
        assert!(String::from_utf8_lossy(&git(&["diff", "--cached", "--name-only"]).stdout).trim().is_empty());
        let _ = fs::remove_dir_all(&base);
    }
}
