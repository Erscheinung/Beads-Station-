// What a conversation changed (0.2.7): the time window to look in, and how to
// say what was found. Pure; the component asks git (read-only) and the shadow
// snapshot store for what falls inside the window.

export interface ConversationCommit { hash: string; short: string; atMs: number; subject: string; /** Set when the commit is on another local branch than the current one. */ branch?: string }
export interface SnapshotEntry { id: string; label: string; at: number; folded?: boolean }

/** A little slack after the last write: a commit often lands just after the agent's final turn. */
export const TAIL_MS = 2 * 60_000

/** From when the session file was created (else an hour before its last write) to a little after its last write. */
export function conversationWindow(summary: { createdMs?: number; modifiedMs: number }): { fromMs: number; toMs: number } {
  const fromMs = summary.createdMs && summary.createdMs > 0 ? summary.createdMs : summary.modifiedMs - 60 * 60_000
  return { fromMs: Math.max(0, fromMs), toMs: summary.modifiedMs + TAIL_MS }
}

/** Snapshot times may be seconds or milliseconds; count the ones inside the window. */
export function snapshotsIn(entries: readonly SnapshotEntry[], window: { fromMs: number; toMs: number }): SnapshotEntry[] {
  return entries.filter(entry => {
    const at = entry.at < 1e12 ? entry.at * 1000 : entry.at
    return !entry.folded && at >= window.fromMs && at <= window.toMs
  })
}

export function changesLabel(commits: number, snapshots: number): string {
  if (commits === 0 && snapshots === 0) return 'No commits or snapshots while it ran'
  const parts: string[] = []
  if (commits) parts.push(`${commits} commit${commits === 1 ? '' : 's'}`)
  if (snapshots) parts.push(`${snapshots} snapshot${snapshots === 1 ? '' : 's'}`)
  return parts.join(' · ')
}
