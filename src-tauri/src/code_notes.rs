//! Notes already left in the code: TODO, FIXME, HACK and XXX comments in the
//! files git tracks. The Board offers them as things to hand over or keep.
//! Read only: one bounded `git grep`, no shell, and nothing leaves the machine.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MAX_NOTES: usize = 60;
const MAX_BYTES: u64 = 256 * 1024;
const TIME_LIMIT: Duration = Duration::from_secs(5);

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct CodeNote {
    pub path: String,
    pub line: u32,
    pub kind: String,
    pub text: String,
}

/// One `path NUL line NUL text` row of `git grep -n -z`. None when the line only mentions the word.
fn parse(row: &str) -> Option<CodeNote> {
    let mut parts = row.splitn(3, '\0');
    let (path, line, source) = (parts.next()?, parts.next()?.parse().ok()?, parts.next()?);
    // A minified line holds no note for a person.
    if source.len() > 400 { return None }
    let (at, kind) = ["TODO", "FIXME", "HACK", "XXX"].iter().filter_map(|kind| source.find(kind).map(|at| (at, *kind))).min()?;
    // Only a comment counts, not a string or a name that holds the word.
    let before = source[..at].trim_end();
    if !["//", "#", "/*", "*", "--", ";", "<!--", "%", "\"\"\""].iter().any(|mark| before.ends_with(mark)) { return None }
    let mut rest = &source[at + kind.len()..];
    // TODO(name): text
    if rest.starts_with('(') { rest = &rest[rest.find(')')? + 1..] }
    let rest = rest.trim_start();
    let rest = rest.strip_prefix([':', '-']).unwrap_or(rest);
    let text: String = rest.trim_end_matches("*/").trim_end_matches("-->").chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    // Too short to act on ("TODO: fix").
    if text.chars().count() < 8 { return None }
    let text = if text.chars().count() > 160 { format!("{}…", text.chars().take(159).collect::<String>().trim_end()) } else { text };
    Some(CodeNote { path: path.to_string(), line, kind: kind.to_string(), text })
}

pub fn read_notes(root: &Path) -> Result<Vec<CodeNote>, String> {
    let git = crate::binresolve::resolve_bin("git")?;
    let mut child = Command::new(git)
        .current_dir(root)
        .args(["grep", "-n", "-z", "-I", "--no-color", "-w", "-E", "TODO|FIXME|HACK|XXX", "--", "."])
        .args([":(exclude)*.md", ":(exclude)*.min.*", ":(exclude)*.lock", ":(exclude)*.svg", ":(exclude).beads", ":(exclude)**/vendor/**", ":(exclude)**/node_modules/**", ":(exclude)**/third_party/**"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not read the notes in this folder: {e}"))?;
    let stdout = child.stdout.take().ok_or("git gave no output")?;
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stdout.take(MAX_BYTES).read_to_end(&mut bytes);
        bytes
    });
    // Reading stops at the byte limit or when git ends; a huge or stuck repository ends at the time limit.
    let started = Instant::now();
    while !reader.is_finished() && started.elapsed() < TIME_LIMIT { std::thread::sleep(Duration::from_millis(15)) }
    let _ = child.kill();
    let _ = child.wait();
    let bytes = reader.join().unwrap_or_default();
    let text = String::from_utf8_lossy(&bytes);
    let mut notes: Vec<CodeNote> = Vec::new();
    for note in text.lines().filter_map(parse) {
        // One busy file must not fill the list.
        if notes.iter().filter(|other| other.path == note.path).count() >= 5 { continue }
        notes.push(note);
        if notes.len() >= MAX_NOTES { break }
    }
    // What someone marked as broken comes first.
    notes.sort_by_key(|note| if note.kind == "FIXME" { 0 } else { 1 });
    Ok(notes)
}

#[tauri::command]
pub async fn code_notes(repo_path: String) -> Result<Vec<CodeNote>, String> {
    tauri::async_runtime::spawn_blocking(move || read_notes(Path::new(&repo_path))).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_comments_and_leaves_mentions() {
        let note = |source: &str| parse(&format!("src/a.ts\0{}\0{source}", 12)).map(|n| (n.kind, n.text));
        assert_eq!(note("  // TODO(sam): handle expired cards"), Some(("TODO".into(), "handle expired cards".into())));
        assert_eq!(note("/* FIXME - totals round twice */"), Some(("FIXME".into(), "totals round twice".into())));
        assert_eq!(note("# HACK keep until the next release"), Some(("HACK".into(), "keep until the next release".into())));
        assert_eq!(note("x = 1 // TODO: fix"), None);
        assert_eq!(note("const TODO = 'a list of things'"), None);
        assert_eq!(note("print('TODO: not a comment here')"), None);
        assert_eq!(note(&format!("// TODO: {}", "x".repeat(500))), None);
    }

    #[test]
    fn reads_tracked_files_only_and_nothing_outside_git() {
        let root = std::env::temp_dir().join(format!("bs-notes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("a.rs"), "// TODO: write the summary\n// FIXME: crashes on an empty list\n").unwrap();
        std::fs::write(root.join("b.rs"), "// TODO: this file is not tracked\n").unwrap();
        let git = |args: &[&str]| assert!(Command::new("git").current_dir(&root).args(args).output().unwrap().status.success());
        git(&["init", "-q"]);
        git(&["add", "a.rs"]);
        let notes = read_notes(&root).unwrap();
        assert_eq!(notes.iter().map(|n| (n.path.as_str(), n.line, n.kind.as_str())).collect::<Vec<_>>(), [("a.rs", 2, "FIXME"), ("a.rs", 1, "TODO")]);
        std::fs::remove_dir_all(root.join(".git")).unwrap();
        assert!(read_notes(&root).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}
