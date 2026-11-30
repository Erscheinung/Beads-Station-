//! A git worktree per ticket (Code-d2o.6).
//!
//! Two agents in one checkout step on each other's files. From a ticket the
//! user can create a worktree on a branch named after the ticket, in a sibling
//! folder (`<repo>-worktrees/<ticket>`), and open it as its own workspace.
//! Only `git worktree add` and `git worktree list` run; nothing is removed.
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    pub branch: Option<String>,
}

/// A ticket id safe for a branch and a folder name: `Code-12.3` → `code-12.3`.
pub(crate) fn ticket_slug(ticket: &str) -> Option<String> {
    let t = ticket.trim();
    let ok = !t.is_empty() && t.len() <= 64 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_') && !t.starts_with(['-', '.']) && !t.contains("..");
    ok.then(|| t.to_ascii_lowercase())
}

pub(crate) fn branch_for(ticket: &str) -> Option<String> {
    ticket_slug(ticket).map(|slug| format!("bead/{slug}"))
}

/// `<parent>/<repo name>-worktrees/<slug>`.
pub(crate) fn folder_for(repo: &Path, ticket: &str) -> Option<PathBuf> {
    let slug = ticket_slug(ticket)?;
    let name = repo.file_name()?.to_string_lossy().into_owned();
    Some(repo.parent()?.join(format!("{name}-worktrees")).join(slug))
}

/// Parse `git worktree list --porcelain`.
pub(crate) fn parse_list(text: &str) -> Vec<Worktree> {
    let mut out = Vec::new();
    let mut current: Option<Worktree> = None;
    for line in text.lines() {
        if let Some(path) = line.strip_prefix("worktree ") {
            if let Some(done) = current.take() { out.push(done) }
            current = Some(Worktree { path: path.to_string(), branch: None });
        } else if let Some(branch) = line.strip_prefix("branch ") {
            if let Some(tree) = current.as_mut() { tree.branch = Some(branch.trim_start_matches("refs/heads/").to_string()) }
        }
    }
    if let Some(done) = current { out.push(done) }
    out
}

fn git(repo: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git").arg("-C").arg(repo).args(args).output().map_err(|e| format!("git: {e}"))?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

fn repo_dir(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.is_dir() { return Err("The workspace folder is not available".into()) }
    Ok(path)
}

pub(crate) fn list(repo: &Path) -> Result<Vec<Worktree>, String> {
    Ok(parse_list(&git(repo, &["worktree", "list", "--porcelain"])?))
}

/// Create (or find) the ticket's worktree and return its folder.
pub(crate) fn create(repo: &Path, ticket: &str) -> Result<Worktree, String> {
    let branch = branch_for(ticket).ok_or("That is not a ticket id")?;
    let folder = folder_for(repo, ticket).ok_or("The workspace has no parent folder")?;
    let folder_text = folder.to_string_lossy().into_owned();
    if let Some(existing) = list(repo)?.into_iter().find(|tree| tree.branch.as_deref() == Some(branch.as_str()) || tree.path == folder_text) {
        return Ok(existing);
    }
    if folder.exists() { return Err(format!("{folder_text} already exists and is not a worktree of this repository")) }
    if let Some(parent) = folder.parent() { std::fs::create_dir_all(parent).map_err(|e| e.to_string())? }
    let branch_exists = git(repo, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")]).is_ok();
    if branch_exists {
        git(repo, &["worktree", "add", &folder_text, &branch])?;
    } else {
        git(repo, &["worktree", "add", "-b", &branch, &folder_text])?;
    }
    Ok(Worktree { path: folder_text, branch: Some(branch) })
}

#[tauri::command]
pub async fn worktree_list(workspace_path: String) -> Result<Vec<Worktree>, String> {
    let repo = repo_dir(&workspace_path)?;
    tauri::async_runtime::spawn_blocking(move || list(&repo)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn worktree_create(workspace_path: String, ticket: String) -> Result<Worktree, String> {
    let repo = repo_dir(&workspace_path)?;
    tauri::async_runtime::spawn_blocking(move || create(&repo, &ticket)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe() {
        assert_eq!(branch_for("Code-12.3").as_deref(), Some("bead/code-12.3"));
        assert!(branch_for("../etc").is_none());
        assert!(branch_for("-x").is_none());
        assert!(branch_for("a b").is_none());
        assert_eq!(folder_for(Path::new("/w/app"), "Code-1").unwrap(), PathBuf::from("/w/app-worktrees/code-1"));
    }

    #[test]
    fn parses_porcelain() {
        let text = "worktree /w/app\nHEAD abc\nbranch refs/heads/main\n\nworktree /w/app-worktrees/code-1\nHEAD def\nbranch refs/heads/bead/code-1\n\nworktree /w/detached\nHEAD 123\ndetached\n";
        assert_eq!(parse_list(text), vec![
            Worktree { path: "/w/app".into(), branch: Some("main".into()) },
            Worktree { path: "/w/app-worktrees/code-1".into(), branch: Some("bead/code-1".into()) },
            Worktree { path: "/w/detached".into(), branch: None },
        ]);
    }

    #[test]
    fn creates_once_in_a_temp_repo() {
        let base = std::env::temp_dir().join(format!("bs-worktree-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo = base.join("app");
        std::fs::create_dir_all(&repo).unwrap();
        let run = |args: &[&str]| assert!(Command::new("git").arg("-C").arg(&repo).args(args).output().unwrap().status.success(), "{args:?}");
        run(&["init", "-q", "-b", "main"]);
        run(&["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"]);
        let first = create(&repo, "Code-7").unwrap();
        assert!(first.path.ends_with("app-worktrees/code-7"), "{}", first.path);
        assert!(Path::new(&first.path).join(".git").exists());
        let again = create(&repo, "Code-7").unwrap();
        assert_eq!(again.path.trim_start_matches("/private"), first.path.trim_start_matches("/private"));
        assert!(list(&repo).unwrap().iter().any(|tree| tree.branch.as_deref() == Some("bead/code-7")));
        let _ = std::fs::remove_dir_all(&base);
    }
}
