//! Image and video peek (Code-3fv.5).
//!
//! The page shows a media file through Tauri's asset protocol, so no file
//! bytes cross IPC and videos get range requests. The protocol's scope is
//! empty at start; `media_peek_allow` adds exactly one validated file at a
//! time. The page never sends a shell string: `media_open` runs fixed macOS
//! programs with the path as one argument, and none of them script other apps,
//! so no permission prompt appears.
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
pub fn media_peek_allow(app: tauri::AppHandle, path: String) -> Result<MediaInfo, String> {
    let (file, info) = validate(&path)?;
    app.asset_protocol_scope().allow_file(&file).map_err(|e| e.to_string())?;
    Ok(info)
}

/// `preview` (Preview for images, the default app for video), `quicklook`, or `reveal`.
#[tauri::command]
pub fn media_open(path: String, action: String) -> Result<(), String> {
    let (file, info) = validate(&path)?;
    let mut command = match action.as_str() {
        "preview" if info.kind == "image" => {
            let mut c = Command::new("/usr/bin/open");
            c.args(["-a", "Preview"]);
            c
        }
        "preview" => Command::new("/usr/bin/open"),
        "reveal" => {
            let mut c = Command::new("/usr/bin/open");
            c.arg("-R");
            c
        }
        "quicklook" => {
            let mut c = Command::new("/usr/bin/qlmanage");
            c.arg("-p");
            c
        }
        _ => return Err("Unknown action".into()),
    };
    command.arg(&file).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    // Reap in the background; qlmanage stays up until its window closes.
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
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
