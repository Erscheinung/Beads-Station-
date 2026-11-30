// The Session's per-prompt timeline (Code-d2o.8): what each prompt changed,
// "Erase" to put the files back as they were before it (asks first; the
// erase itself is snapshotted, so it can be undone), and "Fold earlier" to
// tidy the list into one checkpoint. Never touches the user's own git.

import { useEffect, useState } from 'react'
import { eraseToSnapshot, foldBefore, loadSnapshots, promptRows, snapshotChanges, useSnapshotTimeline, type SnapshotChange, type SnapshotEntry } from './snapshots'
import { requestDestructiveAction } from '../../state/destructiveActions'
import { relativeTime } from './transcripts'

function PromptRow({ workspace, entry, next, onMessage }: { workspace: string; entry: SnapshotEntry; next: string; onMessage: (text: string) => void }) {
  const [changes, setChanges] = useState<SnapshotChange[] | null>(null)
  useEffect(() => {
    let cancelled = false
    snapshotChanges(workspace, entry.id, next).then(list => { if (!cancelled) setChanges(list) }).catch(() => { if (!cancelled) setChanges([]) })
    return () => { cancelled = true }
  }, [workspace, entry.id, next])
  const erase = () => requestDestructiveAction({
    kind: 'files',
    title: 'Erase this prompt’s work?',
    detail: `Files go back to how they were before “${entry.label.slice(0, 80)}”. Later prompts’ changes go too. A snapshot is taken first, so this can be undone from the timeline.`,
    always: true,
    onConfirm: async () => {
      try {
        const report = await eraseToSnapshot(workspace, entry.id)
        onMessage(`Erased: ${report.restored} file${report.restored === 1 ? '' : 's'} restored, ${report.removed} removed.`)
      } catch (failure) { onMessage(String(failure)) }
    },
  })
  return <li style={styles.row} data-testid="snapshot-row">
    <div style={{ minWidth: 0, flex: 1 }}>
      <p style={styles.label} title={entry.label}>{entry.label || 'Prompt'}</p>
      <p style={styles.meta}>{relativeTime(entry.at)} · {changes === null ? '…' : changes.length === 0 ? 'no file changes' : `${changes.length} file${changes.length === 1 ? '' : 's'}: ${changes.slice(0, 3).map(c => c.path.split('/').pop()).join(', ')}${changes.length > 3 ? '…' : ''}`}</p>
    </div>
    <button style={styles.quiet} onClick={erase} disabled={changes?.length === 0} title="Put the files back as they were before this prompt">Erase</button>
    <button style={styles.quiet} onClick={() => void foldBefore(workspace, entry.id)} title="Fold the prompts before this one into a single checkpoint">Fold earlier</button>
  </li>
}

export function SnapshotTimeline({ workspace }: { workspace: string }) {
  const entries = useSnapshotTimeline(workspace)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => { void loadSnapshots(workspace) }, [workspace])
  const rows = promptRows(entries)
  const folded = entries.filter(entry => entry.folded).length
  return <section data-testid="snapshot-timeline" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <strong style={{ fontSize: 12 }}>Prompts</strong>
    {rows.length === 0
      ? <p style={styles.meta}>Each prompt you send here gets a snapshot of the files first, kept outside your git. Then you can see what it changed and erase it.</p>
      : <ul style={styles.list}>{rows.map(({ entry, next }) => <PromptRow key={entry.id} workspace={workspace} entry={entry} next={next} onMessage={setMessage} />)}</ul>}
    {folded > 0 && <p style={styles.meta}>{folded} earlier prompt{folded === 1 ? '' : 's'} folded into a checkpoint.</p>}
    {message && <p role="status" style={styles.meta}>{message}</p>}
  </section>
}

const styles: Record<string, React.CSSProperties> = {
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  row: { display: 'flex', gap: 6, alignItems: 'center', padding: '6px 4px', borderBottom: '1px solid var(--bs-border)' },
  label: { margin: 0, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  meta: { margin: 0, fontSize: 11.5, color: 'var(--bs-fg-muted)' },
  quiet: { padding: '3px 8px', borderRadius: 6, border: '1px solid var(--bs-border)', background: 'var(--bs-bg)', color: 'var(--bs-fg)', cursor: 'pointer', fontSize: 11.5, flexShrink: 0 },
}
