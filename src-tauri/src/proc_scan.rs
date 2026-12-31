//! Shared, short-lived cache around one `sysinfo::System`.
//!
//! Multiple panes poll foreground processes, headless child agents, and
//! external agents. Reusing one `System` and refreshing the full process table
//! at most once every 2 s avoids repeating hundreds of OS queries across panes,
//! while callers that require a current snapshot (e.g. before signaling a pid
//! or on an explicit session lookup) can pass `fresh = true`.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use once_cell::sync::Lazy;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

use crate::pty::ProcessRow;

pub(crate) const CACHE_TTL: Duration = Duration::from_secs(2);

struct ProcCache {
    system: System,
    last_all: Option<Instant>,
}

static CACHE: Lazy<Mutex<ProcCache>> = Lazy::new(|| {
    Mutex::new(ProcCache {
        system: System::new(),
        last_all: None,
    })
});

pub(crate) fn should_refresh(last: Option<Instant>, now: Instant, ttl: Duration, fresh: bool) -> bool {
    fresh || last.is_none_or(|at| now.saturating_duration_since(at) >= ttl)
}

/// Run `f` against the shared `System` after ensuring the full process table
/// was refreshed within `CACHE_TTL` (or immediately when `fresh` is true).
/// Only fetches `cmd`; callers may refresh extra fields like `cwd`, `cpu` or
/// `environ` for the few matching PIDs inside `f`.
pub(crate) fn with_all_processes<T>(fresh: bool, f: impl FnOnce(&mut System) -> T) -> T {
    let mut cache = CACHE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let now = Instant::now();
    if should_refresh(cache.last_all, now, CACHE_TTL, fresh) {
        // Always: a shell that execs an agent keeps its pid, so a command line read once can be out of date.
        let kind = ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always);
        cache.system.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        cache.last_all = Some(Instant::now());
    }
    f(&mut cache.system)
}

/// `leader` and everything below it, at most 12 levels, with up to `args`
/// arguments each. Walks a parent index, so the other few hundred processes on
/// the machine are never copied.
pub(crate) fn tree_rows(system: &System, leader: u32, args: usize) -> Vec<ProcessRow> {
    let mut children: HashMap<Pid, Vec<Pid>> = HashMap::new();
    for (pid, process) in system.processes() {
        if let Some(parent) = process.parent() { children.entry(parent).or_default().push(*pid) }
    }
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    let mut level = vec![Pid::from_u32(leader)];
    for _ in 0..12 {
        let mut next = Vec::new();
        for pid in level {
            if !seen.insert(pid) { continue }
            if let Some(process) = system.process(pid) {
                rows.push(ProcessRow {
                    pid: pid.as_u32(),
                    parent: process.parent().map(|p| p.as_u32()),
                    argv: process.cmd().iter().take(args).map(|a| a.to_string_lossy().into_owned()).collect(),
                });
            }
            next.extend(children.get(&pid).into_iter().flatten().copied());
        }
        if next.is_empty() { break }
        level = next;
    }
    rows
}

/// Refresh only the given PIDs with the requested fields, without scanning the
/// rest of the process table.
pub(crate) fn with_some_processes<T>(
    pids: &[u32],
    kind: ProcessRefreshKind,
    f: impl FnOnce(&mut System) -> T,
) -> T {
    let mut cache = CACHE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let ids: Vec<Pid> = pids.iter().map(|pid| Pid::from_u32(*pid)).collect();
    cache.system.refresh_processes_specifics(ProcessesToUpdate::Some(&ids), true, kind);
    f(&mut cache.system)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ttl_gate_skips_within_window_and_honours_fresh() {
        let t0 = Instant::now();
        let ttl = Duration::from_secs(2);
        assert!(should_refresh(None, t0, ttl, false));
        assert!(!should_refresh(Some(t0), t0 + Duration::from_millis(500), ttl, false));
        assert!(should_refresh(Some(t0), t0 + Duration::from_millis(500), ttl, true));
        assert!(should_refresh(Some(t0), t0 + ttl, ttl, false));
    }

    #[cfg(unix)]
    #[test]
    fn cached_all_scan_and_targeted_refresh_preserve_table() {
        let me = std::process::id();
        let count_all = with_all_processes(true, |system| {
            assert!(system.process(Pid::from_u32(me)).is_some());
            system.processes().len()
        });
        assert!(count_all >= 1);
        // Targeted single-PID refresh must not wipe the cached table.
        let (found_me, count_after) = with_some_processes(
            &[me],
            ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always),
            |system| (system.process(Pid::from_u32(me)).is_some(), system.processes().len()),
        );
        assert!(found_me);
        let parent = std::os::unix::process::parent_id();
        let rows = with_all_processes(true, |system| tree_rows(system, parent, 1));
        assert_eq!(rows[0].pid, parent);
        assert!(rows.iter().any(|row| row.pid == me && row.argv.len() == 1));
        assert!(count_after >= count_all.saturating_sub(5), "count_after={count_after} vs count_all={count_all}");
    }
}
