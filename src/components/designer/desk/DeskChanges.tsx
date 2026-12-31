import { memo, useMemo, useState } from 'react'
import type { Project } from '../../../state/projects'
import { DiffViewer } from '../DiffViewer'
import { formatBytes, type FileChange } from '../sessionChanges'
import { composePrompt, diffHunks, lineLabel, type HunkRange } from './deskLogic'
import { handDraftToSession } from './DeskNotes'

function FilePreview({ file, project }: { file: FileChange; project: Project }) {
  const [selection, setSelection] = useState('')
  const hunks = useMemo(() => diffHunks(file.diff), [file.diff])
  const range = hunks.find(hunk => lineLabel(hunk) === selection)
  const picker = hunks.length > 0 && <select aria-label="Change request scope" value={range ? selection : ''} onChange={event => setSelection(event.target.value)}>
    <option value="">Whole file</option>
    {hunks.map((hunk, index) => <option key={index} value={lineLabel(hunk)}>Hunk {index + 1} · {lineLabel(hunk)}</option>)}
  </select>
  return <div className="desk-preview">
    <DiffViewer {...file} diff={range?.patch ?? file.diff} workspacePath={project.path} actions={picker} />
    <ChangeRequest path={file.path} workspaceId={project.id} range={range} />
  </div>
}

function ChangeRequest({ path, workspaceId, range }: { path: string; workspaceId: string; range?: HunkRange }) {
  const [editing, setEditing] = useState(false)
  const [words, setWords] = useState('')
  if (!editing) return <button type="button" className="desk-btn" onClick={() => setEditing(true)}>Ask for a change</button>
  const prompt = composePrompt(path, words, range)
  return <form className="desk-request" onSubmit={event => {
    event.preventDefault()
    if (prompt) handDraftToSession(workspaceId, prompt)
  }}>
    <code>{path}{range && `, around ${lineLabel(range)}`}</code>
    <textarea autoFocus rows={3} aria-label="Requested change" placeholder="What should change?" value={words} onChange={event => setWords(event.target.value)} />
    <div className="desk-actions">
      <button className="desk-btn desk-primary" disabled={!prompt}>Open draft in Session</button>
      <button type="button" className="desk-btn" onClick={() => setEditing(false)}>Cancel</button>
      <span>Copies and pins the draft. Nothing is sent.</span>
    </div>
  </form>
}

export const DeskChanges = memo(function DeskChanges({ changes, project }: { changes: FileChange[]; project: Project }) {
  const [open, setOpen] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const limit = 6
  if (!changes.length) return null
  const largest = Math.max(1, ...changes.map(file => file.added + file.removed))
  return <section aria-label="What changed">
    <h2>What changed</h2>
    <div className="desk-panel">
      {(showAll ? changes : changes.slice(0, limit)).map(file => {
        const expanded = open === file.path
        const lines = file.added + file.removed
        return <div key={file.path} className="desk-file">
          <button className="desk-row" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : file.path)}>
            <span className={`codicon codicon-chevron-${expanded ? 'down' : 'right'}`} aria-hidden />
            <code title={file.path}>{file.path}</code>
            {lines > 0 ? <>
              <span className="desk-stats"><span>+{file.added}</span> <span>−{file.removed}</span></span>
              <span className="desk-bar" aria-hidden>
                <i style={{ width: `${100 * file.added / largest}%` }} />
                <i style={{ width: `${100 * file.removed / largest}%` }} />
              </span>
            </> : <span>{file.binary ? formatBytes(file.size) : file.kind}</span>}
          </button>
          {expanded && <FilePreview file={file} project={project} />}
        </div>
      })}
    </div>
    {changes.length > limit && <button className="desk-link" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
      {showAll ? 'Show fewer files' : `Show ${changes.length - limit} more`}
    </button>}
  </section>
})
