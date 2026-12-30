//! Does the command a launcher is about to type exist in the user's shell?
//!
//! Launchers type a line such as `gemini` into a pane. If the user's shell has
//! no such command the pane only prints "command not found", so the app asks
//! first. The answer comes from the user's own interactive login shell (aliases
//! and functions live there, not in the app's environment) and from nothing
//! else: the command is only looked up, never run.
//!
//! One call also lists alternatives for the Gemini launcher: `agy` (Google
//! Antigravity) on the PATH, and aliases whose expansion mentions `agy` or
//! `gemini`, so the user can pick one instead of typing it from memory.
use serde::Serialize;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const TIMEOUT: Duration = Duration::from_secs(6);

#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Alternative {
    /// What to type: an alias, function or binary name.
    pub command: String,
    /// What it expands to, when it is an alias.
    pub expansion: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommandProbe {
    /// The first word that was looked up.
    pub word: String,
    pub found: bool,
    /// What the word is an alias for, when it is one.
    pub expansion: Option<String>,
    pub alternatives: Vec<Alternative>,
}

/// A command word is a plain name; anything with shell syntax is refused rather than quoted.
fn valid_word(word: &str) -> bool {
    !word.is_empty() && word.len() <= 64 && word.chars().all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
}

/// The shell program: the user's own, or zsh (the macOS default).
fn login_shell() -> String {
    std::env::var("SHELL").ok().filter(|shell| shell.starts_with('/')).unwrap_or_else(|| "/bin/zsh".into())
}

fn script(word: &str, wants_alternatives: bool) -> String {
    // `command -v` prints a path, a function name or `alias name='…'` (bash and zsh alike).
    let mut text = format!("printf '__BS_WORD__%s\\n' \"$(command -v -- {word} 2>/dev/null)\"; ");
    if wants_alternatives {
        text.push_str("printf '__BS_AGY__%s\\n' \"$(command -v -- agy 2>/dev/null)\"; alias 2>/dev/null | sed 's/^/__BS_ALIAS__/'; ");
    }
    text
}

/// Pull the markers out of a shell's output, ignoring whatever the user's rc files print.
pub(crate) fn parse_probe(word: &str, output: &str) -> CommandProbe {
    let mut resolved = String::new();
    let mut agy = false;
    let mut aliases: Vec<(String, String)> = Vec::new();
    for line in output.lines() {
        if let Some(rest) = line.strip_prefix("__BS_WORD__") {
            resolved = rest.trim().to_string();
        } else if let Some(rest) = line.strip_prefix("__BS_AGY__") {
            agy = !rest.trim().is_empty();
        } else if let Some(rest) = line.strip_prefix("__BS_ALIAS__") {
            // zsh: `name=value` or `name='value'`; bash: `alias name='value'`.
            let rest = rest.strip_prefix("alias ").unwrap_or(rest);
            if let Some((name, value)) = rest.split_once('=') {
                let value = value.trim().trim_matches(|c| c == '\'' || c == '"').to_string();
                aliases.push((name.trim().to_string(), value));
            }
        }
    }
    let expansion = alias_expansion(&resolved);
    let mut alternatives = Vec::new();
    if agy && word != "agy" {
        alternatives.push(Alternative { command: "agy".into(), expansion: None });
    }
    for (name, value) in aliases {
        let first = value.split_whitespace().next().unwrap_or("").rsplit('/').next().unwrap_or("").to_string();
        if name != word && (first == "agy" || first == "gemini") && !alternatives.iter().any(|a| a.command == name) {
            alternatives.push(Alternative { command: name, expansion: Some(value) });
        }
    }
    CommandProbe { word: word.to_string(), found: !resolved.is_empty(), expansion, alternatives }
}

/// `alias google='agy --x'` (bash/zsh `command -v` output) to `agy --x`.
pub(crate) fn alias_expansion(resolved: &str) -> Option<String> {
    let rest = resolved.strip_prefix("alias ")?;
    let (_, value) = rest.split_once('=')?;
    Some(value.trim().trim_matches(|c| c == '\'' || c == '"').to_string())
}

fn run_probe(word: &str, wants_alternatives: bool) -> Result<CommandProbe, String> {
    if !valid_word(word) {
        return Err("Not a plain command name".into());
    }
    login_shell_output(&script(word, wants_alternatives), TIMEOUT).map(|text| parse_probe(word, &text))
}

/// Run a fixed script in the user's interactive login shell and return what it
/// printed. Callers check any word they put into the script first.
pub(crate) fn login_shell_output(script: &str, timeout: Duration) -> Result<String, String> {
    let mut child = Command::new(login_shell())
        .arg("-ilc")
        .arg(script)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("start shell: {error}"))?;
    let mut stdout = child.stdout.take().ok_or("no output")?;
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);
        text
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The shell took too long to answer".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(25)),
            Err(error) => return Err(error.to_string()),
        }
    }
    reader.join().map_err(|_| "reader failed".to_string())
}

/// Look a command word up in the user's login shell. Reads nothing but the shell's
/// own answer, and runs nothing but `command -v`.
#[tauri::command]
pub async fn command_probe(word: String, alternatives: Option<bool>) -> Result<CommandProbe, String> {
    tauri::async_runtime::spawn_blocking(move || run_probe(&word, alternatives == Some(true)))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_names_are_looked_up() {
        assert!(valid_word("gemini") && valid_word("agy") && valid_word("my-cli_2.0"));
        assert!(!valid_word("") && !valid_word("a b") && !valid_word("a;rm") && !valid_word("$(x)") && !valid_word("a/b"));
    }

    #[test]
    fn a_missing_word_lists_agy_and_aliases_that_lead_to_it() {
        let output = "p10k noise\n__BS_WORD__\n__BS_AGY__/home/u/.local/bin/agy\n__BS_ALIAS__ccd='claude --dangerously-skip-permissions'\n__BS_ALIAS__google='agy --dangerously-skip-permissions'\n__BS_ALIAS__g=gemini\n__BS_ALIAS__ll='ls -l'\n";
        let probe = parse_probe("gemini", output);
        assert!(!probe.found);
        assert_eq!(probe.expansion, None);
        assert_eq!(
            probe.alternatives,
            vec![
                Alternative { command: "agy".into(), expansion: None },
                Alternative { command: "google".into(), expansion: Some("agy --dangerously-skip-permissions".into()) },
                Alternative { command: "g".into(), expansion: Some("gemini".into()) },
            ]
        );
    }

    #[test]
    fn an_alias_is_found_and_its_expansion_kept() {
        let probe = parse_probe("google", "__BS_WORD__alias google='agy --dangerously-skip-permissions'\n");
        assert!(probe.found);
        assert_eq!(probe.expansion.as_deref(), Some("agy --dangerously-skip-permissions"));
        let plain = parse_probe("gemini", "__BS_WORD__/opt/homebrew/bin/gemini\n");
        assert!(plain.found && plain.expansion.is_none() && plain.alternatives.is_empty());
    }

    #[test]
    fn a_real_login_shell_answers_for_a_command_that_exists_and_one_that_does_not() {
        // `ls` exists in every shell; the made-up name does not. Skips quietly where no shell runs.
        let Ok(found) = run_probe("ls", false) else { return };
        assert!(found.found);
        assert!(!run_probe("bs-no-such-command-xyz", false).unwrap().found);
        assert!(run_probe("a b", false).is_err());
    }
}
