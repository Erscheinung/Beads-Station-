//! What a conversation changed (0.2.7): the git commits made in its folder
//! while it was running, for the Designer's History. Read-only `git log` and
//! `git show`; nothing is written, and only the workspace the page names is read.
use std::path::Path;
use std::process::{Command, Stdio};

use serde::Serialize;

const MAX_COMMITS: usize = 30;
const MAX_PATCH_BYTES: usize = 400 * 1024;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConversationCommit {
    pub hash: String,
    pub short: String,
    pub at_ms: u64,
    pub subject: String,
}

/// Parse `git log --format=%H%x1f%h%x1f%ct%x1f%s` output.
pub(crate) fn parse_log(raw: &str) -> Vec<ConversationCommit> {
    raw.lines()
        .filter_map(|line| {
            let mut parts = line.split('\u{1f}');
            let hash = parts.next()?.trim();
            let short = parts.next()?.trim();
            let seconds: u64 = parts.next()?.trim().parse().ok()?;
            let subject = parts.next().unwrap_or("").trim();
            (hash.len() >= 7 && hash.bytes().all(|b| b.is_ascii_hexdigit())).then(|| ConversationCommit {
                hash: hash.to_string(),
                short: short.to_string(),
                at_ms: seconds * 1000,
                subject: subject.chars().take(200).collect(),
            })
        })
        .take(MAX_COMMITS)
        .collect()
}

fn workspace(path: &str) -> Result<&Path, String> {
    let dir = Path::new(path);
    if !dir.is_absolute() || !dir.is_dir() { return Err("Not a workspace folder".into()) }
    Ok(dir)
}

/// Commits whose commit time falls in `[from_ms, to_ms]`, newest first, at most 30.
#[tauri::command]
pub async fn conversation_commits(workspace_path: String, from_ms: u64, to_ms: u64) -> Result<Vec<ConversationCommit>, String> {
    let dir = workspace(&workspace_path)?.to_path_buf();
    if to_ms < from_ms { return Ok(Vec::new()) }
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new("git")
            .arg("-C").arg(&dir)
            .args(["log", "--no-merges", "--format=%H%x1f%h%x1f%ct%x1f%s"])
            .arg(format!("--since=@{}", from_ms / 1000))
            .arg(format!("--until=@{}", to_ms.div_ceil(1000)))
            .arg(format!("-n{MAX_COMMITS}"))
            .stdin(Stdio::null()).stderr(Stdio::null())
            .output().map_err(|e| e.to_string())?;
        // Not a repository, or no commits yet: nothing changed that git knows of.
        if !out.status.success() { return Ok(Vec::new()) }
        Ok(parse_log(&String::from_utf8_lossy(&out.stdout)))
    }).await.map_err(|e| e.to_string())?
}

/// One commit's patch, clipped, for the diff viewer.
#[tauri::command]
pub async fn conversation_commit_diff(workspace_path: String, hash: String) -> Result<String, String> {
    let dir = workspace(&workspace_path)?.to_path_buf();
    if hash.len() < 7 || hash.len() > 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) { return Err("Not a commit id".into()) }
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new("git")
            .arg("-C").arg(&dir)
            .args(["show", "--format=", "--patch", "--no-color", "--no-ext-diff"])
            .arg(&hash)
            .stdin(Stdio::null()).stderr(Stdio::null())
            .output().map_err(|e| e.to_string())?;
        if !out.status.success() { return Err("That commit is not in this folder".into()) }
        let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
        if text.len() > MAX_PATCH_BYTES {
            let mut end = MAX_PATCH_BYTES;
            while !text.is_char_boundary(end) { end -= 1 }
            text.truncate(end);
            text.push_str("\n… (clipped)");
        }
        Ok(text)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_log_lines_and_skips_junk() {
        let raw = "0123456789abcdef0123456789abcdef01234567\u{1f}0123456\u{1f}1700000000\u{1f}Fix the header\nnot a commit\n";
        let commits = parse_log(raw);
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].short, "0123456");
        assert_eq!(commits[0].at_ms, 1_700_000_000_000);
        assert_eq!(commits[0].subject, "Fix the header");
    }

    #[tokio::test]
    async fn finds_commits_in_the_window_only() {
        let dir = std::env::temp_dir().join(format!("bs-conv-changes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let git = |args: &[&str], date: &str| {
            Command::new("git").arg("-C").arg(&dir).args(args)
                .env("GIT_COMMITTER_DATE", date).env("GIT_AUTHOR_DATE", date)
                .output().unwrap()
        };
        git(&["init", "-q"], "@1700000000 +0000");
        std::fs::write(dir.join("a.txt"), "1").unwrap();
        git(&["add", "."], "@1700000000 +0000");
        git(&["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "early"], "@1700000000 +0000");
        std::fs::write(dir.join("a.txt"), "2").unwrap();
        git(&["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qam", "during"], "@1700000600 +0000");
        let path = dir.to_string_lossy().into_owned();
        let found = conversation_commits(path.clone(), 1_700_000_300_000, 1_700_000_900_000).await.unwrap();
        assert_eq!(found.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(), vec!["during"]);
        let patch = conversation_commit_diff(path.clone(), found[0].hash.clone()).await.unwrap();
        assert!(patch.contains("+2"));
        assert!(conversation_commit_diff(path, "zzzz; rm".into()).await.is_err());
    }
}
