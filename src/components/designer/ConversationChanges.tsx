// The "what changed" chip under a History conversation (0.2.7). Asks git for
// commits made in the conversation's folder while it ran, and the snapshot
// store for snapshots taken then; a click lists them and a commit opens its
// diff. Read-only, and only for the conversation being read.

import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { DiffViewer } from './DiffViewer'
import { changesLabel, conversationWindow, snapshotsIn, type ConversationCommit, type SnapshotEntry } from './conversationChangesLogic'

export function ConversationChanges({ workspacePath, summary }: { workspacePath: string; summary: { id: string; createdMs?: number; modifiedMs: number } }) {
  const [commits, setCommits] = useState<ConversationCommit[] | null>(null)
  const [snapshots, setSnapshots] = useState<SnapshotEntry[]>([])
  const [open, setOpen] = useState(false)
  const [diff, setDiff] = useState<{ hash: string; text: string } | null>(null)
  const { fromMs, toMs } = conversationWindow(summary)

  useEffect(() => {
    let live = true
    setCommits(null); setDiff(null); setOpen(false)
    invoke<ConversationCommit[]>('conversation_commits', { workspacePath, fromMs: Math.round(fromMs), toMs: Math.round(toMs) })
      .then(found => { if (live) setCommits(Array.isArray(found) ? found : []) })
      .catch(() => { if (live) setCommits([]) })
    invoke<SnapshotEntry[]>('snapshot_list', { workspace: workspacePath })
      .then(found => { if (live) setSnapshots(Array.isArray(found) ? snapshotsIn(found, { fromMs, toMs }) : []) })
      .catch(() => { if (live) setSnapshots([]) })
    return () => { live = false }
    // The window moves as the conversation grows; re-read when its last write moves by a minute or more.
  }, [workspacePath, summary.id, Math.floor(toMs / 60_000)]) // eslint-disable-line react-hooks/exhaustive-deps

  const showDiff = (hash: string) => {
    if (diff?.hash === hash) { setDiff(null); return }
    invoke<string>('conversation_commit_diff', { workspacePath, hash })
      .then(text => setDiff({ hash, text }))
      .catch(reason => setDiff({ hash, text: String(reason) }))
  }

  if (commits === null) return null
  const empty = commits.length === 0 && snapshots.length === 0
  return <div className="du-conv-changes" data-testid="history-changes">
    <button type="button" className="du-chip" aria-expanded={open} disabled={empty} onClick={() => setOpen(value => !value)}
      title="Commits made in this folder and snapshots taken while this conversation ran">{changesLabel(commits.length, snapshots.length)}</button>
    {open && <ul className="du-conv-changes__list">
      {commits.map(commit => <li key={commit.hash}>
        <button type="button" className="du-link-btn" onClick={() => showDiff(commit.hash)} aria-expanded={diff?.hash === commit.hash}>
          <code>{commit.short}</code> {commit.subject}{commit.branch && <span className="du-conv-changes__branch"> on {commit.branch}</span>}
        </button>
        {diff?.hash === commit.hash && <DiffViewer diff={diff.text} workspacePath={workspacePath} />}
      </li>)}
      {snapshots.map(snapshot => <li key={snapshot.id} className="du-conv-changes__snap">Snapshot before “{snapshot.label}”</li>)}
    </ul>}
  </div>
}
