import { useEffect, useState, type RefObject } from 'react'
import { openDesignerView } from '../../../state/designerNav'
import { addShelfItem, useShelf } from '../shelf'

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true }
  catch { return false }
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState('')
  return <button className="desk-btn" aria-label={`Copy ${label}`} onClick={async () => {
    setStatus(await copy(text) ? 'Copied' : 'Copy failed')
  }}>
    <span className="codicon codicon-copy" aria-hidden /> <span aria-live="polite">{status || 'Copy'}</span>
  </button>
}

// Shelf owns the text. Only an explicit handoff makes a pin appear beside Session.
const drafts = new Map<string, { pinId: string; copied: Promise<boolean> }>()

export function handDraftToSession(workspaceId: string, text: string) {
  const pin = addShelfItem(workspaceId, { kind: 'note', value: text, source: 'Desk change request' })
  drafts.set(workspaceId, { pinId: pin.id, copied: copy(text) })
  openDesignerView('session')
}

export function SessionDraft({ workspaceId }: { workspaceId: string }) {
  const draft = drafts.get(workspaceId)
  const pin = useShelf(workspaceId).find(item => item.id === draft?.pinId)
  const [status, setStatus] = useState('')
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    let active = true
    void draft?.copied.then(ok => {
      if (active) setStatus(ok ? 'Copied and pinned.' : 'Pinned. Clipboard unavailable.')
    })
    return () => { active = false }
  }, [draft])
  if (!pin || dismissed) return null
  return <section className="desk-draft" aria-label="Session draft" onKeyDown={event => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
  }}>
    <strong>Draft</strong>
    <p>{pin.value}</p>
    <span role="status">{status} Nothing sent. Paste when ready.</span>
    <div className="desk-actions">
      <CopyButton label="draft" text={pin.value} />
      <button className="desk-btn" onClick={() => { drafts.delete(workspaceId); setDismissed(true) }}>Dismiss</button>
    </div>
  </section>
}

export function DeskNotes({ workspaceId, inputRef }: { workspaceId: string; inputRef: RefObject<HTMLInputElement | null> }) {
  const pins = useShelf(workspaceId)
  const [text, setText] = useState('')
  return <section aria-label="Notes and pins">
    <div className="desk-heading">
      <h2>Notes and pins</h2>
      {pins.length > 0 && <button className="desk-link" onClick={() => openDesignerView('shelf')}>View pinned</button>}
    </div>
    <form className="desk-capture" onSubmit={event => {
      event.preventDefault()
      if (!text.trim()) return
      addShelfItem(workspaceId, { kind: 'note', value: text.trim(), source: 'Desk' })
      setText('')
      inputRef.current?.focus()
    }}>
      <input ref={inputRef} aria-label="Quick note" placeholder="Write a note and press Enter" value={text} onChange={event => setText(event.target.value)} />
      <button className="desk-btn" disabled={!text.trim()}><span className="codicon codicon-pin" aria-hidden /> Pin</button>
    </form>
    {pins.slice(0, 3).map(item => <div className="desk-pin" key={item.id}>
      <span className="desk-clamp" title={item.value}>{item.kind === 'note' ? item.value : item.label}</span>
      <CopyButton label={item.label} text={item.value} />
    </div>)}
  </section>
}

const starters = [
  'Explain this folder to me',
  'Find what is broken and list it, change nothing',
  'Where should I start reading this project?',
  'Show me how to run this locally',
]

export function StartingBoard({ onFiles, onNote }: { onFiles: () => void; onNote: () => void }) {
  return <section aria-label="Starting board">
    <div className="desk-choices">
      <button onClick={() => openDesignerView('session')}><span className="codicon codicon-comment-discussion" aria-hidden />Start a session</button>
      <button onClick={onFiles}><span className="codicon codicon-folder-opened" aria-hidden />Look around the files</button>
      <button onClick={onNote}><span className="codicon codicon-edit" aria-hidden />Write down a thought</button>
    </div>
    <h2>Prompt starters</h2>
    {starters.map(text => <div className="desk-pin" key={text}><span>{text}</span><CopyButton label={text} text={text} /></div>)}
  </section>
}
