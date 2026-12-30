//! Apple Reminders alerts (0.2.9, experimental, macOS only).
//!
//! A reminder due now in a list of our own is the lightest way to reach an
//! iPhone without a server: iCloud delivers it. AppleScript rather than
//! EventKit: no new dependency, nothing loaded until an alert is sent, and the
//! permission covers controlling Reminders, not reading every reminder.
//!
//! The scripts are constants. Text reaches them as arguments (`on run argv`),
//! never pasted in, so a workspace name cannot become code.
//!
//! This is one-way. Nothing here reads a reminder's state back, so completing
//! one on the phone cannot approve or answer anything.
use serde::Serialize;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const LIST_NAME: &str = "Beads Station";
/// "Now", plus a moment for iCloud to carry it to the phone before it is due.
const DUE_IN_SECONDS: &str = "20";
const MAX_TITLE: usize = 160;
const MAX_NOTE: usize = 300;
const ID_PREFIX: &str = "x-apple-reminder://";
/// The first call waits for the user to answer macOS's permission question.
const PERMISSION_TIMEOUT: Duration = Duration::from_secs(120);
const CALL_TIMEOUT: Duration = Duration::from_secs(30);

const PREPARE: &str = r#"on run argv
  set listName to item 1 of argv
  tell application "Reminders"
    if not (exists list listName) then make new list with properties {name:listName}
  end tell
  return "ok"
end run"#;

const CREATE: &str = r#"on run argv
  set listName to item 1 of argv
  set dueDate to (current date) + ((item 2 of argv) as integer)
  set theTitle to item 3 of argv
  set theNote to item 4 of argv
  tell application "Reminders"
    if not (exists list listName) then make new list with properties {name:listName}
    set theReminder to make new reminder at end of reminders of list listName with properties {name:theTitle, body:theNote, due date:dueDate, remind me date:dueDate}
    return id of theReminder
  end tell
end run"#;

/// Looks only inside our own list. A reminder the user deleted is skipped.
const COMPLETE: &str = r#"on run argv
  set listName to item 1 of argv
  tell application "Reminders"
    repeat with wantedId in rest of argv
      set theId to wantedId as text
      try
        set completed of (first reminder of list listName whose id is theId) to true
      end try
    end repeat
  end tell
  return "ok"
end run"#;

#[derive(Debug, PartialEq, Serialize)]
pub struct ReminderError {
    /// macOS refused: only System Settings can change that.
    denied: bool,
    message: String,
}

impl ReminderError {
    fn failed(message: impl Into<String>) -> Self {
        Self { denied: false, message: message.into() }
    }
}

/// -1743 is errAEEventNotPermitted; the wording is localized, the number is not.
fn explain(stderr: &str) -> ReminderError {
    let text = stderr.trim();
    if text.contains("(-1743)") {
        return ReminderError { denied: true, message: "macOS did not allow Beads Station to use Reminders.".into() };
    }
    ReminderError::failed(if text.is_empty() { "Reminders did not answer.".to_string() } else { text.chars().take(300).collect() })
}

/// One line of plain text, bounded.
fn clean(text: &str, limit: usize) -> String {
    let line: String = text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    line.trim().chars().take(limit).collect()
}

/// Only ids Reminders itself hands out.
fn valid_id(id: &str) -> bool {
    id.strip_prefix(ID_PREFIX).is_some_and(|rest| {
        !rest.is_empty() && rest.len() <= 100 && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    })
}

/// Run one script. Calls take turns, so two alerts cannot both create the list.
fn run_script(script: &str, args: &[&str], timeout: Duration) -> Result<String, ReminderError> {
    if !cfg!(target_os = "macos") {
        return Err(ReminderError::failed("Apple Reminders is only on macOS."));
    }
    static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _turn = TURN.lock().unwrap_or_else(|error| error.into_inner());
    let mut child = Command::new("/usr/bin/osascript")
        .args(["-e", script])
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| ReminderError::failed(format!("Could not run osascript: {error}")))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() >= timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(ReminderError::failed("Reminders took too long to answer."));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(error) => return Err(ReminderError::failed(error.to_string())),
        }
    }
    // The output is one short line, so it cannot have filled the pipe above.
    let output = child.wait_with_output().map_err(|error| ReminderError::failed(error.to_string()))?;
    if !output.status.success() {
        return Err(explain(&String::from_utf8_lossy(&output.stderr)));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

async fn off_main_thread<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, ReminderError> + Send + 'static,
) -> Result<T, ReminderError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| ReminderError::failed(error.to_string()))?
}

/// Make the list. Called when the user turns the switch on: this is the moment
/// macOS asks for permission.
#[tauri::command]
pub async fn reminders_prepare() -> Result<(), ReminderError> {
    off_main_thread(|| run_script(PREPARE, &[LIST_NAME], PERMISSION_TIMEOUT).map(|_| ())).await
}

/// Create one reminder due now; returns its id.
#[tauri::command]
pub async fn reminders_create(title: String, note: String) -> Result<String, ReminderError> {
    off_main_thread(move || {
        let (title, note) = (clean(&title, MAX_TITLE), clean(&note, MAX_NOTE));
        if title.is_empty() {
            return Err(ReminderError::failed("A reminder needs a title."));
        }
        let id = run_script(CREATE, &[LIST_NAME, DUE_IN_SECONDS, &title, &note], CALL_TIMEOUT)?;
        if valid_id(&id) { Ok(id) } else { Err(ReminderError::failed("Reminders returned an unexpected id.")) }
    })
    .await
}

/// Complete reminders this app made. Anything that is not such an id is dropped.
#[tauri::command]
pub async fn reminders_complete(ids: Vec<String>) -> Result<(), ReminderError> {
    off_main_thread(move || {
        let mut args = vec![LIST_NAME];
        args.extend(ids.iter().map(String::as_str).filter(|id| valid_id(id)).take(50));
        if args.len() == 1 {
            return Ok(());
        }
        run_script(COMPLETE, &args, CALL_TIMEOUT).map(|_| ())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_reminder_ids_are_accepted() {
        assert!(valid_id("x-apple-reminder://6F9619FF-8B86-D011-B42D-00CF4FC964FF"));
        for bad in ["", "x-apple-reminder://", "6F9619FF", "x-apple-reminder://a b", "x-apple-reminder://a\"", "https://example.com"] {
            assert!(!valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn text_is_one_bounded_line() {
        assert_eq!(clean("  a\nb\u{7}c  ", 10), "a b c");
        assert_eq!(clean(&"é".repeat(200), 160).chars().count(), 160);
    }

    #[test]
    fn a_refusal_is_told_apart_from_a_failure_in_any_language() {
        assert!(explain("execution error: Nicht autorisiert (-1743)").denied);
        let other = explain("execution error: Reminders got an error (-10000)");
        assert!(!other.denied && other.message.contains("-10000"));
        assert_eq!(explain("").message, "Reminders did not answer.");
    }

    #[test]
    fn scripts_take_text_as_arguments_and_never_read_completion_back() {
        for script in [PREPARE, CREATE, COMPLETE] {
            assert!(script.starts_with("on run argv"));
            assert!(!script.contains("get completed") && !script.contains("delete"));
        }
    }
}
