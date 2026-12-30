//! Can the installed Claude Code use Remote Control? (0.2.9)
//!
//! Asked only while "Claude on my phone" is on. The answer comes from the user's
//! own login shell, because that is where the command (or its alias) lives:
//! `--version`, `--help` and `auth status`. None of them starts a session or a
//! model turn. Only a verdict and the version reach the page, never the
//! account's email or a gateway URL.
//!
//! An unknown flag makes `claude` exit with an error, so `--remote-control` is
//! only added after a clear yes.
//! TODO(you): Windows has no login shell to ask, so the answer there is "unknown".
use serde::Serialize;
use serde_json::Value;

/// First version that reads CLAUDE_CLIENT_PRESENCE_FILE. The docs name no
/// minimum for the flag itself, so the help text is checked too.
const MIN_VERSION: (u32, u32, u32) = (2, 1, 181);

#[derive(Debug, PartialEq, Serialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum Verdict {
    Ready,
    /// The shell does not know the command.
    Missing,
    TooOld,
    SignedOut,
    /// An API key, a long-lived token or a cloud provider.
    WrongLogin,
    /// Requests go to a gateway.
    Gateway,
    /// Turned off by a setting or an environment variable.
    TurnedOff,
    Unknown,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct RemoteControlProbe {
    verdict: Verdict,
    version: Option<String>,
    /// What the command is an alias for: it may already carry the flag.
    expansion: Option<String>,
}

fn valid_command(word: &str) -> bool {
    !word.is_empty()
        && word.len() <= 200
        && !word.starts_with('-')
        && word.chars().all(|c| c.is_ascii_alphanumeric() || "._+-/~".contains(c))
}

/// Plain pipes and substitutions, so zsh, bash and fish all read it.
fn script(word: &str) -> String {
    format!(
        "printf '__BS_WORD__%s\\n' \"$(command -v {word} 2>/dev/null)\"; \
         printf '__BS_VERSION__%s\\n' \"$({word} --version 2>/dev/null)\"; \
         {word} --help 2>/dev/null | grep -e '--remote-control' | sed 's/^/__BS_FLAG__/'; \
         {word} auth status 2>/dev/null | sed 's/^/__BS_AUTH__/'; \
         printf '\\n__BS_BASE__%s\\n' \"$ANTHROPIC_BASE_URL\"; \
         printf '__BS_OFF__%s\\n' \"$CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC$CLAUDE_CODE_DISABLE_FEATURE_FLAGS\""
    )
}

/// `2.1.358 (Claude Code)` to numbers.
fn parse_version(text: &str) -> Option<(u32, u32, u32)> {
    let mut parts = text.split_whitespace().next()?.split('.');
    let mut number = || parts.next()?.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok();
    Some((number()?, number()?, number()?))
}

fn is_anthropic(base_url: &str) -> bool {
    let host = base_url.split("://").last().unwrap_or("").split(['/', ':']).next().unwrap_or("");
    host == "api.anthropic.com"
}

/// Turn the shell's answer into a verdict. `turned_off` reads the user's
/// `disableRemoteControl` setting from the folder `auth status` names.
fn parse(output: &str, turned_off: impl Fn(&str) -> bool) -> RemoteControlProbe {
    let all = |marker: &str| -> Vec<&str> { output.lines().filter_map(|line| line.strip_prefix(marker)).collect() };
    let first = |marker: &str| all(marker).first().map(|text| text.trim()).unwrap_or("").to_string();

    let resolved = first("__BS_WORD__");
    let expansion = crate::command_probe::alias_expansion(&resolved);
    let version_text = first("__BS_VERSION__");
    let version = parse_version(&version_text);
    let auth: Value = serde_json::from_str(&all("__BS_AUTH__").join("\n")).unwrap_or(Value::Null);
    let text = |key: &str| auth.get(key).and_then(Value::as_str).unwrap_or("");
    let base = first("__BS_BASE__");

    let verdict = if resolved.is_empty() {
        Verdict::Missing
    } else if version.is_none() {
        Verdict::Unknown
    } else if version < Some(MIN_VERSION) || all("__BS_FLAG__").is_empty() {
        Verdict::TooOld
    } else if !base.is_empty() && !is_anthropic(&base) {
        Verdict::Gateway
    } else if !first("__BS_OFF__").is_empty() || turned_off(text("configDirectory")) {
        Verdict::TurnedOff
    } else if auth.get("loggedIn").and_then(Value::as_bool) == Some(false) {
        Verdict::SignedOut
    } else if !matches!(text("apiProvider"), "" | "firstParty") || !matches!(text("authMethod"), "" | "claude.ai") {
        Verdict::WrongLogin
    } else {
        // No readable login: let Claude decide. It starts normally either way.
        Verdict::Ready
    };
    let version = version.map(|(major, minor, patch)| format!("{major}.{minor}.{patch}"));
    RemoteControlProbe { verdict, version, expansion }
}

fn disabled_in_settings(config_dir: &str) -> bool {
    if config_dir.is_empty() {
        return false;
    }
    std::fs::read_to_string(std::path::Path::new(config_dir).join("settings.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .is_some_and(|settings| settings.get("disableRemoteControl").and_then(Value::as_bool) == Some(true))
}

#[tauri::command]
pub async fn remote_control_probe(command: String) -> Result<RemoteControlProbe, String> {
    if !valid_command(&command) {
        return Err("Not a plain command name".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::command_probe::login_shell_output(&script(&command), std::time::Duration::from_secs(20))
            .map(|output| parse(&output, disabled_in_settings))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const AUTH: &str = "__BS_AUTH__{\n__BS_AUTH__  \"loggedIn\": true,\n__BS_AUTH__  \"authMethod\": \"claude.ai\",\n__BS_AUTH__  \"apiProvider\": \"firstParty\",\n__BS_AUTH__  \"email\": \"person@example.com\"\n__BS_AUTH__}\n";

    fn answer(version: &str, flag: bool, auth: &str, base: &str, off: &str) -> String {
        let flag = if flag { "__BS_FLAG__  --remote-control [name]  Start\n" } else { "" };
        format!("rc noise\n__BS_WORD__/usr/local/bin/claude\n__BS_VERSION__{version}\n{flag}{auth}\n__BS_BASE__{base}\n__BS_OFF__{off}\n")
    }
    fn verdict(output: &str) -> Verdict {
        parse(output, |_| false).verdict
    }

    #[test]
    fn a_current_signed_in_claude_is_ready_and_no_account_detail_leaves() {
        let probe = parse(&answer("2.1.358 (Claude Code)", true, AUTH, "", ""), |_| false);
        assert_eq!(probe, RemoteControlProbe { verdict: Verdict::Ready, version: Some("2.1.358".into()), expansion: None });
        assert!(!serde_json::to_string(&probe).unwrap().contains("example.com"));
        assert_eq!(verdict(&answer("2.1.358", true, AUTH, "https://api.anthropic.com/v1", "")), Verdict::Ready);
    }

    #[test]
    fn every_other_answer_says_why() {
        assert_eq!(verdict("__BS_WORD__\n__BS_VERSION__\n"), Verdict::Missing);
        assert_eq!(verdict(&answer("", true, AUTH, "", "")), Verdict::Unknown);
        assert_eq!(verdict(&answer("2.1.180", true, AUTH, "", "")), Verdict::TooOld);
        assert_eq!(verdict(&answer("2.1.358", false, AUTH, "", "")), Verdict::TooOld);
        assert_eq!(verdict(&answer("2.1.358", true, AUTH, "https://gateway.example/api.anthropic.com", "")), Verdict::Gateway);
        assert_eq!(verdict(&answer("2.1.358", true, AUTH, "", "1")), Verdict::TurnedOff);
        assert_eq!(parse(&answer("2.1.358", true, AUTH, "", ""), |_| true).verdict, Verdict::TurnedOff);
        assert_eq!(verdict(&answer("2.1.358", true, &AUTH.replace("true", "false"), "", "")), Verdict::SignedOut);
        assert_eq!(verdict(&answer("2.1.358", true, &AUTH.replace("claude.ai", "oauth_token"), "", "")), Verdict::WrongLogin);
        assert_eq!(verdict(&answer("2.1.358", true, &AUTH.replace("firstParty", "bedrock"), "", "")), Verdict::WrongLogin);
    }

    #[test]
    fn an_alias_is_passed_on_so_its_own_flag_can_be_seen() {
        let output = answer("2.1.358", true, AUTH, "", "").replace("/usr/local/bin/claude", "alias ccd='claude --rc'");
        assert_eq!(parse(&output, |_| false).expansion.as_deref(), Some("claude --rc"));
    }

    #[test]
    fn versions_compare_as_numbers_and_odd_commands_are_refused() {
        assert!(parse_version("2.1.99").unwrap() < parse_version("2.1.181").unwrap());
        assert_eq!(parse_version("not a version"), None);
        assert!(valid_command("claude") && valid_command("~/bin/claude-2") && valid_command("/opt/x/claude"));
        assert!(!valid_command("a;b") && !valid_command("a b") && !valid_command("$(x)") && !valid_command("-x") && !valid_command(""));
    }
}
