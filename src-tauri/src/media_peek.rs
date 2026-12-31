//! Image and video peek (Code-3fv.5).
//!
//! The page shows a media file through Tauri's asset protocol, so no file
//! bytes cross IPC and videos get range requests. The protocol's scope is
//! empty at start; `media_peek_allow` adds exactly one validated file at a
//! time. The page never sends a shell string: `media_open` runs fixed
//! programs with the path as one argument, and none of them script other apps,
//! so no permission prompt appears. 0.2.7 adds sibling stepping and a compare
//! against the committed (HEAD) version of a tracked image.
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;
use tauri::Manager;

const MAX_BYTES: u64 = 10 * 1024 * 1024 * 1024;
const IMAGE: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "heic", "bmp", "tiff", "ico"];
const VIDEO: &[&str] = &["mp4", "mov", "m4v", "webm"];

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub path: String,
    pub bytes: u64,
    pub kind: &'static str,
}

fn kind_of(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if IMAGE.contains(&ext.as_str()) {
        Some("image")
    } else if VIDEO.contains(&ext.as_str()) {
        Some("video")
    } else {
        None
    }
}

/// `~` and `~/x` expand against HOME; everything else must be absolute.
fn expand(raw: &str) -> Result<PathBuf, String> {
    if raw == "~" || raw.starts_with("~/") {
        let home = std::env::var_os("HOME").map(PathBuf::from).filter(|p| p.is_absolute()).ok_or("No home folder")?;
        return Ok(home.join(raw.trim_start_matches('~').trim_start_matches('/')));
    }
    let path = PathBuf::from(raw);
    if path.is_absolute() { Ok(path) } else { Err("The path must be absolute".into()) }
}

/// Canonicalise and check one media file. Rejects directories, other file
/// types, missing files and anything over 10 GB.
pub(crate) fn validate(raw: &str) -> Result<(PathBuf, MediaInfo), String> {
    let path = expand(raw)?.canonicalize().map_err(|_| "That file does not exist".to_string())?;
    let kind = kind_of(&path).ok_or("Not an image or video file")?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Not a regular file".into());
    }
    if meta.len() > MAX_BYTES {
        return Err("The file is larger than 10 GB".into());
    }
    let info = MediaInfo { path: path.to_string_lossy().into_owned(), bytes: meta.len(), kind };
    Ok((path, info))
}

#[tauri::command]
pub async fn media_peek_allow(app: tauri::AppHandle, path: String) -> Result<MediaInfo, String> {
    let (file, info) = tauri::async_runtime::spawn_blocking(move || validate(&path))
        .await
        .map_err(|e| e.to_string())??;
    app.asset_protocol_scope().allow_file(&file).map_err(|e| e.to_string())?;
    Ok(info)
}

/// `preview` (Preview for images, the default app for video), `quicklook`, or `reveal`.
/// macOS runs fixed programs; Linux uses `xdg-open`; Windows uses `explorer`.
/// The path is always one argument, never a shell string.
#[tauri::command]
pub async fn media_open(path: String, action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (file, info) = validate(&path)?;
        let mut command = open_command(&file, &action, info.kind)?;
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        let mut child = command.spawn().map_err(|e| e.to_string())?;
        // Reap in the background; qlmanage stays up until its window closes.
        std::thread::spawn(move || { let _ = child.wait(); });
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(target_os = "macos")]
fn open_command(file: &Path, action: &str, kind: &str) -> Result<Command, String> {
    let mut c = match action {
        "preview" if kind == "image" => { let mut c = Command::new("/usr/bin/open"); c.args(["-a", "Preview"]); c }
        "preview" => Command::new("/usr/bin/open"),
        "reveal" => { let mut c = Command::new("/usr/bin/open"); c.arg("-R"); c }
        "quicklook" => { let mut c = Command::new("/usr/bin/qlmanage"); c.arg("-p"); c }
        _ => return Err("Unknown action".into()),
    };
    c.arg(file);
    Ok(c)
}

#[cfg(target_os = "windows")]
fn open_command(file: &Path, action: &str, _kind: &str) -> Result<Command, String> {
    let mut c = Command::new("explorer");
    match action {
        "preview" => { c.arg(file); }
        // explorer wants "/select,<path>" as one argument.
        "reveal" => { let mut arg = std::ffi::OsString::from("/select,"); arg.push(file.as_os_str()); c.arg(arg); }
        "quicklook" => return Err("Quick Look is only on macOS".into()),
        _ => return Err("Unknown action".into()),
    }
    Ok(c)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn open_command(file: &Path, action: &str, _kind: &str) -> Result<Command, String> {
    let mut c = Command::new("xdg-open");
    match action {
        "preview" => { c.arg(file); }
        // No portable "select in file manager": open the folder that holds it.
        "reveal" => { c.arg(file.parent().unwrap_or(file)); }
        "quicklook" => return Err("Quick Look is only on macOS".into()),
        _ => return Err("Unknown action".into()),
    }
    Ok(c)
}

const MAX_SIBLINGS: usize = 500;

/// Other images and videos in the same folder, sorted by name, so the peek can
/// step with the arrow keys. Bounded; only regular files with media extensions.
pub(crate) fn siblings(file: &Path) -> Vec<String> {
    let Some(dir) = file.parent() else { return Vec::new() };
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| kind_of(p).is_some() && p.is_file())
        .take(MAX_SIBLINGS * 4)
        .collect();
    found.sort_by_key(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default());
    found.truncate(MAX_SIBLINGS);
    found.into_iter().map(|p| p.to_string_lossy().into_owned()).collect()
}

#[tauri::command]
pub async fn media_siblings(path: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (file, _) = validate(&path)?;
        Ok(siblings(&file))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeadVersion {
    pub info: MediaInfo,
    /// The committed bytes equal the file on disk.
    pub unchanged: bool,
}

const MAX_HEAD_BYTES: usize = 64 * 1024 * 1024;

/// The committed (HEAD) bytes of a tracked image, or None when it is untracked,
/// not in a repository, or too big. Read-only `git show`.
pub(crate) fn head_bytes(file: &Path) -> Option<Vec<u8>> {
    let dir = file.parent()?;
    let top = Command::new("git").arg("-C").arg(dir).args(["rev-parse", "--show-toplevel"]).stderr(Stdio::null()).output().ok()?;
    if !top.status.success() { return None }
    let root = PathBuf::from(String::from_utf8_lossy(&top.stdout).trim()).canonicalize().ok()?;
    let rel = file.strip_prefix(&root).ok()?.to_string_lossy().replace('\\', "/");
    let shown = Command::new("git").arg("-C").arg(&root).arg("show").arg(format!("HEAD:{rel}")).stderr(Stdio::null()).output().ok()?;
    (shown.status.success() && shown.stdout.len() <= MAX_HEAD_BYTES).then_some(shown.stdout)
}

/// Write the HEAD version of an image to a temp file, allow just that file in
/// the asset scope, and describe it. Images only.
#[tauri::command]
pub async fn media_head_version(app: tauri::AppHandle, path: String) -> Result<Option<HeadVersion>, String> {
    let prepared = tauri::async_runtime::spawn_blocking(move || -> Result<Option<(PathBuf, HeadVersion)>, String> {
        let (file, info) = validate(&path)?;
        if info.kind != "image" { return Ok(None) }
        let Some(bytes) = head_bytes(&file) else { return Ok(None) };
        let unchanged = std::fs::read(&file).map(|now| now == bytes).unwrap_or(false);
        let dir = std::env::temp_dir().join("beads-station-peek-head");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let ext = file.extension().and_then(|e| e.to_str()).unwrap_or("img").to_ascii_lowercase();
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        std::hash::Hash::hash(&file, &mut hasher);
        let out = dir.join(format!("{:016x}.{ext}", std::hash::Hasher::finish(&hasher)));
        std::fs::write(&out, &bytes).map_err(|e| e.to_string())?;
        let info = MediaInfo { path: out.to_string_lossy().into_owned(), bytes: bytes.len() as u64, kind: "image" };
        Ok(Some((out, HeadVersion { info, unchanged })))
    })
    .await
    .map_err(|e| e.to_string())??;
    let Some((out, head)) = prepared else { return Ok(None) };
    app.asset_protocol_scope().allow_file(&out).map_err(|e| e.to_string())?;
    Ok(Some(head))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bs-media-peek-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn accepts_images_and_videos() {
        let dir = scratch("ok");
        std::fs::write(dir.join("a.PNG"), b"x").unwrap();
        std::fs::write(dir.join("b.mov"), b"xy").unwrap();
        let (_, image) = validate(dir.join("a.PNG").to_str().unwrap()).unwrap();
        assert_eq!((image.kind, image.bytes), ("image", 1));
        let (_, video) = validate(dir.join("b.mov").to_str().unwrap()).unwrap();
        assert_eq!((video.kind, video.bytes), ("video", 2));
    }

    #[test]
    fn rejects_directories_other_types_missing_and_relative() {
        let dir = scratch("bad");
        std::fs::create_dir_all(dir.join("folder.png")).unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        assert!(validate(dir.join("folder.png").to_str().unwrap()).is_err());
        assert!(validate(dir.join("notes.txt").to_str().unwrap()).is_err());
        assert!(validate(dir.join("missing.png").to_str().unwrap()).is_err());
        assert!(validate("shots/demo.png").is_err());
    }

    #[test]
    fn lists_media_siblings_sorted_and_skips_other_files() {
        let dir = scratch("sib");
        for name in ["b.png", "A.jpg", "c.mp4", "notes.txt"] { std::fs::write(dir.join(name), b"x").unwrap(); }
        std::fs::create_dir_all(dir.join("folder.png")).unwrap();
        let (file, _) = validate(dir.join("b.png").to_str().unwrap()).unwrap();
        let names: Vec<String> = siblings(&file).iter().map(|p| Path::new(p).file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, vec!["A.jpg", "b.png", "c.mp4"]);
    }

    #[test]
    fn reads_the_committed_version_of_a_tracked_image_only() {
        let dir = scratch("git");
        let _ = std::fs::remove_dir_all(dir.join(".git"));
        let git = |args: &[&str]| Command::new("git").arg("-C").arg(&dir).args(args).output().unwrap();
        git(&["init", "-q"]);
        std::fs::write(dir.join("shot.png"), b"old").unwrap();
        git(&["add", "shot.png"]);
        git(&["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "x"]);
        std::fs::write(dir.join("shot.png"), b"new").unwrap();
        std::fs::write(dir.join("loose.png"), b"x").unwrap();
        let (tracked, _) = validate(dir.join("shot.png").to_str().unwrap()).unwrap();
        assert_eq!(head_bytes(&tracked).as_deref(), Some(&b"old"[..]));
        let (untracked, _) = validate(dir.join("loose.png").to_str().unwrap()).unwrap();
        assert_eq!(head_bytes(&untracked), None);
    }

    #[test]
    fn follows_symlink_to_the_real_file_and_checks_its_type() {
        let dir = scratch("link");
        std::fs::write(dir.join("secret.txt"), b"x").unwrap();
        #[cfg(unix)]
        {
            let _ = std::fs::remove_file(dir.join("pic.png"));
            std::os::unix::fs::symlink(dir.join("secret.txt"), dir.join("pic.png")).unwrap();
            assert!(validate(dir.join("pic.png").to_str().unwrap()).is_err());
        }
    }
}
