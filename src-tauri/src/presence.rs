//! Is the user at the Mac? (0.2.9)
//!
//! Two opt-in settings need the answer: Claude's phone pushes should stay quiet
//! while the user is here, and Reminders alerts should only be sent when they
//! are not. While either is on, one thread looks every few seconds at two cheap
//! facts (screen locked, seconds since the last input). With both off there is
//! no thread, no file and no timer.
//!
//! Claude Code reads `CLAUDE_CLIENT_PRESENCE_FILE`: while that file exists it
//! skips Remote Control pushes for permission prompts and questions. So the file
//! must never outlive the user's presence. When in doubt it is removed: an extra
//! push is harmless, a silent phone is not.
//!
//! macOS only. Elsewhere nothing starts, no file is made, and the phone always
//! gets its pushes.
//! TODO(you): Windows (`GetLastInputInfo`) and Linux (logind `LockedHint`).
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const MARKER_FILE: &str = "at-this-computer";
pub(crate) const PRESENCE_ENV: &str = "CLAUDE_CLIENT_PRESENCE_FILE";
const TICK: Duration = Duration::from_secs(5);
const SUPPORTED: bool = cfg!(target_os = "macos");

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Signals {
    /// The screen is locked, or this user's session is not the one on screen.
    pub locked: bool,
    pub idle: Duration,
}

/// The whole rule, kept pure so it can be tested without a Mac.
pub(crate) fn is_away(signals: Signals, idle_limit: Duration) -> bool {
    signals.locked || signals.idle >= idle_limit
}

/// Make the marker match `present`. Doing nothing when it already does means it
/// can run on every tick, which also repairs a file someone else removed.
pub(crate) fn sync_marker(path: &Path, present: bool) -> std::io::Result<()> {
    match (present, path.exists()) {
        (true, false) => {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(path, b"")
        }
        (false, true) => std::fs::remove_file(path),
        _ => Ok(()),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct PresenceStatus {
    supported: bool,
    away: bool,
}

struct Watch {
    /// Raised by every stop, so a thread from before the stop knows to end.
    generation: u64,
    running: bool,
    /// Keep the marker file (Claude on my phone is on).
    marker: bool,
    idle_limit: Duration,
    away: bool,
}

static WATCH: Mutex<Watch> = Mutex::new(Watch {
    generation: 0,
    running: false,
    marker: false,
    idle_limit: Duration::from_secs(300),
    away: false,
});

fn watch() -> std::sync::MutexGuard<'static, Watch> {
    WATCH.lock().unwrap_or_else(|error| error.into_inner())
}

/// One stable path, so a session kept alive by the terminal host still points
/// at the right file after the app restarts.
fn marker_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(MARKER_FILE))
}

/// The path a new pane's shell is given, or None when it should get nothing:
/// not macOS, or the user already points the variable at a file of their own.
pub(crate) fn pane_marker(app: &AppHandle) -> Option<PathBuf> {
    if !SUPPORTED || std::env::var_os(PRESENCE_ENV).is_some() {
        return None;
    }
    marker_path(app)
}

/// Look once: update the marker and the state. Returns the status if it changed.
fn look(app: &AppHandle, watch: &mut Watch) -> Option<PresenceStatus> {
    let away = is_away(platform::signals(), watch.idle_limit);
    if let Some(path) = marker_path(app) {
        if let Err(error) = sync_marker(&path, watch.marker && !away) {
            eprintln!("[presence] marker: {error}");
        }
    }
    let changed = away != watch.away;
    watch.away = away;
    changed.then_some(PresenceStatus { supported: SUPPORTED, away })
}

fn run(app: AppHandle, generation: u64) {
    loop {
        std::thread::sleep(TICK);
        let changed = {
            let mut watch = watch();
            if watch.generation != generation {
                return;
            }
            look(&app, &mut watch)
        };
        if let Some(status) = changed {
            let _ = app.emit("presence:changed", status);
        }
    }
}

/// Turn watching on or off. `marker`: Claude on my phone is on. `keep_page`:
/// Reminders alerts are on, so the page has to keep running while hidden.
#[tauri::command]
pub fn presence_configure(app: AppHandle, watching: bool, marker: bool, keep_page: bool, idle_minutes: u32) -> PresenceStatus {
    if !SUPPORTED {
        return PresenceStatus { supported: false, away: false };
    }
    if !watching {
        stop(&app);
        return PresenceStatus { supported: true, away: false };
    }
    platform::set_stay_awake(true);
    platform::set_page_stays_active(&app, keep_page);
    let mut watch = watch();
    watch.marker = marker;
    watch.idle_limit = Duration::from_secs(u64::from(idle_minutes.clamp(1, 60)) * 60);
    look(&app, &mut watch);
    if !watch.running {
        watch.running = true;
        watch.generation += 1;
        let (app, generation) = (app.clone(), watch.generation);
        std::thread::spawn(move || run(app, generation));
    }
    PresenceStatus { supported: true, away: watch.away }
}

fn stop(app: &AppHandle) {
    {
        let mut watch = watch();
        watch.generation += 1;
        watch.running = false;
        watch.marker = false;
        watch.away = false;
        remove_marker(app);
    }
    platform::set_stay_awake(false);
    platform::set_page_stays_active(app, false);
}

/// Also called at launch, whatever the settings: a crash may have left the file
/// behind, and Claude would then never push again.
pub fn remove_marker(app: &AppHandle) {
    if let Some(path) = marker_path(app) {
        let _ = sync_marker(&path, false);
    }
}

/// The app is quitting. The generation goes up first, so a tick that is about
/// to run cannot put the file back.
pub fn shutdown(app: &AppHandle) {
    let mut watch = watch();
    watch.generation += 1;
    remove_marker(app);
}

#[cfg(target_os = "macos")]
mod platform {
    use super::Signals;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::{msg_send, sel};
    use std::ffi::{c_char, c_void};
    use std::sync::Mutex;
    use std::time::Duration;
    use tauri::{AppHandle, Manager};

    type CfRef = *const c_void;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event_type: u32) -> f64;
        fn CGSessionCopyCurrentDictionary() -> CfRef;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFDictionaryGetValue(dictionary: CfRef, key: CfRef) -> CfRef;
        fn CFStringCreateWithCString(allocator: CfRef, text: *const c_char, encoding: u32) -> CfRef;
        fn CFGetTypeID(value: CfRef) -> usize;
        fn CFBooleanGetTypeID() -> usize;
        fn CFBooleanGetValue(value: CfRef) -> u8;
        fn CFRelease(value: CfRef);
    }

    /// kCGEventSourceStateCombinedSessionState: also counts Screen Sharing input.
    const SESSION_STATE: i32 = 0;
    const ANY_INPUT: u32 = u32::MAX;
    const UTF8: u32 = 0x0800_0100;

    /// A boolean in the session dictionary, or None when it is absent.
    unsafe fn flag(session: CfRef, key: &std::ffi::CStr) -> Option<bool> {
        let key = CFStringCreateWithCString(std::ptr::null(), key.as_ptr(), UTF8);
        if key.is_null() {
            return None;
        }
        let value = CFDictionaryGetValue(session, key);
        CFRelease(key);
        (!value.is_null() && CFGetTypeID(value) == CFBooleanGetTypeID()).then(|| CFBooleanGetValue(value) != 0)
    }

    /// Neither call asks for a permission.
    pub(super) fn signals() -> Signals {
        // SAFETY: plain C calls. The session dictionary is owned by us (Copy
        // rule) and released once; borrowed values are not used after that.
        unsafe {
            let seconds = CGEventSourceSecondsSinceLastEventType(SESSION_STATE, ANY_INPUT);
            let idle = Duration::try_from_secs_f64(seconds).unwrap_or_default();
            let session = CGSessionCopyCurrentDictionary();
            if session.is_null() {
                // No session on screen: count as away, so the phone still rings.
                return Signals { locked: true, idle };
            }
            // The lock key is only there while the screen is locked.
            let locked = flag(session, c"CGSSessionScreenIsLocked") == Some(true)
                || flag(session, c"kCGSSessionOnConsoleKey") == Some(false);
            CFRelease(session);
            Signals { locked, idle }
        }
    }

    /// The token App Nap is held off with, as an address: AppKit objects are not
    /// Send, but this one is only passed back to NSProcessInfo, which is thread-safe.
    static ACTIVITY: Mutex<Option<usize>> = Mutex::new(None);
    /// NSActivityUserInitiatedAllowingIdleSystemSleep: no App Nap, the Mac may still sleep.
    const NO_APP_NAP: u64 = 0x00FF_FFFF & !(1 << 20);

    pub(super) fn set_stay_awake(on: bool) {
        let mut activity = ACTIVITY.lock().unwrap_or_else(|error| error.into_inner());
        if activity.is_some() == on {
            return;
        }
        let (Some(info_class), Some(string_class)) = (AnyClass::get(c"NSProcessInfo"), AnyClass::get(c"NSString")) else { return };
        let outcome = crate::crash_guard::guarded(|| unsafe {
            let info: Retained<AnyObject> = msg_send![info_class, processInfo];
            if on {
                let reason: Retained<AnyObject> = msg_send![string_class, stringWithUTF8String: c"Phone alerts are on".as_ptr()];
                let token: Retained<AnyObject> = msg_send![&*info, beginActivityWithOptions: NO_APP_NAP, reason: &*reason];
                *activity = Some(Retained::into_raw(token) as usize);
            } else if let Some(token) = activity.take().and_then(|address| Retained::from_raw(address as *mut AnyObject)) {
                let _: () = msg_send![&*info, endActivity: &*token];
            }
        });
        if let Err(error) = outcome {
            eprintln!("[presence] App Nap: {error}");
        }
    }

    /// WKInactiveSchedulingPolicy: Suspend (WebKit's default) and None.
    const PAGE_SUSPENDS: isize = 0;
    const PAGE_KEEPS_RUNNING: isize = 2;

    /// WebKit suspends a hidden page after a few minutes, and the page is what
    /// reads terminal output. Older than macOS 14 has no such setting.
    pub(super) fn set_page_stays_active(app: &AppHandle, on: bool) {
        static CURRENT: Mutex<bool> = Mutex::new(false);
        let mut current = CURRENT.lock().unwrap_or_else(|error| error.into_inner());
        if *current == on {
            return;
        }
        let Some(window) = app.get_webview_window("main") else { return };
        *current = on;
        let policy = if on { PAGE_KEEPS_RUNNING } else { PAGE_SUSPENDS };
        let _ = window.with_webview(move |webview| {
            let outcome = crate::crash_guard::guarded(|| unsafe {
                let Some(view) = webview.inner().cast::<AnyObject>().as_ref() else { return };
                let configuration: Retained<AnyObject> = msg_send![view, configuration];
                let preferences: Retained<AnyObject> = msg_send![&*configuration, preferences];
                let available: bool = msg_send![&*preferences, respondsToSelector: sel!(setInactiveSchedulingPolicy:)];
                if available {
                    let _: () = msg_send![&*preferences, setInactiveSchedulingPolicy: policy];
                }
            });
            if let Err(error) = outcome {
                eprintln!("[presence] page policy: {error}");
            }
        });
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::Signals;
    pub(super) fn signals() -> Signals {
        Signals { locked: false, idle: std::time::Duration::ZERO }
    }
    pub(super) fn set_stay_awake(_on: bool) {}
    pub(super) fn set_page_stays_active(_app: &tauri::AppHandle, _on: bool) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIMIT: Duration = Duration::from_secs(300);
    fn signals(locked: bool, idle: u64) -> Signals {
        Signals { locked, idle: Duration::from_secs(idle) }
    }

    #[test]
    fn away_means_locked_or_idle_for_the_whole_limit() {
        assert!(!is_away(signals(false, 0), LIMIT));
        assert!(!is_away(signals(false, 299), LIMIT));
        assert!(is_away(signals(false, 300), LIMIT));
        // A lock counts at once, even right after a key press.
        assert!(is_away(signals(true, 0), LIMIT));
    }

    #[test]
    fn the_marker_follows_presence_and_repeating_is_harmless() {
        let dir = std::env::temp_dir().join(format!("bs-presence-{}", uuid::Uuid::new_v4()));
        let path = dir.join("nested").join(MARKER_FILE);
        sync_marker(&path, false).unwrap();
        assert!(!dir.exists(), "being away must not create anything");
        sync_marker(&path, true).unwrap();
        sync_marker(&path, true).unwrap();
        assert!(path.exists());
        // Removed by someone else: the next look puts it back.
        std::fs::remove_file(&path).unwrap();
        sync_marker(&path, true).unwrap();
        assert!(path.exists());
        sync_marker(&path, false).unwrap();
        sync_marker(&path, false).unwrap();
        assert!(!path.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
