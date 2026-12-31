//! Shared, short-lived cache around one `sysinfo::System`.
//!
//! Multiple panes poll foreground processes, headless child agents, and
//! external agents. Reusing one `System` and refreshing the full process table
//! at most once every 2 s avoids repeating hundreds of OS queries across panes,
//! while callers that require a current snapshot (e.g. before signaling a pid
//! or on an explicit session lookup) can pass `fresh = true`.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use once_cell::sync::Lazy;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

pub(crate) const CACHE_TTL: Duration = Duration::from_secs(2);

struct ProcCache {
    system: System,
    last_all: Option<Instant>,
    last_all_cpu: Option<Instant>,
}

static CACHE: Lazy<Mutex<ProcCache>> = Lazy::new(|| {
    Mutex::new(ProcCache {
        system: System::new(),
        last_all: None,
        last_all_cpu: None,
    })
});

pub(crate) fn should_refresh(last: Option<Instant>, now: Instant, ttl: Duration, fresh: bool) -> bool {
    fresh || last.is_none_or(|at| now.saturating_duration_since(at) >= ttl)
}

/// Run `f` against the shared `System` after ensuring the full process table
/// was refreshed within `CACHE_TTL` (or immediately when `fresh` is true).
/// Only fetches `cmd` (and `cpu` when `need_cpu` is true); callers may refresh
/// extra fields like `cwd` or `environ` for the few matching PIDs inside `f`.
pub(crate) fn with_all_processes<T>(fresh: bool, need_cpu: bool, f: impl FnOnce(&mut System) -> T) -> T {
    let mut cache = CACHE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let now = Instant::now();
    let stale_all = should_refresh(cache.last_all, now, CACHE_TTL, fresh);
    let stale_cpu = need_cpu && should_refresh(cache.last_all_cpu, now, CACHE_TTL, fresh);
    if stale_all || stale_cpu {
        let cmd_kind = if fresh { UpdateKind::Always } else { UpdateKind::OnlyIfNotSet };
        let mut kind = ProcessRefreshKind::nothing().with_cmd(cmd_kind);
        if need_cpu {
            kind = kind.with_cpu();
        }
        cache.system.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        let done = Instant::now();
        cache.last_all = Some(done);
        if need_cpu {
            cache.last_all_cpu = Some(done);
        }
    }
    f(&mut cache.system)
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

    #[test]
    fn cached_all_scan_and_targeted_refresh_preserve_table() {
        let me = std::process::id();
        let count_all = with_all_processes(true, false, |system| {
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
        assert!(count_after >= count_all.saturating_sub(5), "count_after={count_after} vs count_all={count_all}");
    }
}
