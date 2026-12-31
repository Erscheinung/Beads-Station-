import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { useBdSnapshot, type BdSnapshotState } from '../../../lib/bdCache'
import { openAttentionItem, useAttentionItems } from '../../../state/attention'
import { openDesignerView } from '../../../state/designerNav'
import { paneWorkspaceName } from '../../../state/paneNotifications'
import type { Project } from '../../../state/projects'
import { setSkin } from '../../../state/skin'
import { spawnFileNavTab } from '../../../state/termPanes'
import type { Issue } from '../../../types/issue'
import { InitializeBeadsAction } from '../../InitializeBeadsAction'
import { useAllNativeRuns } from '../nativeRuns'
import { openNewRequestModal } from '../NewRequestModal'
import { Conversations, Today } from './Conversations'
import { DeskChanges } from './DeskChanges'
import { DeskNotes, StartingBoard } from './DeskNotes'
import { greetingSentence, ribbonSegments } from './deskLogic'
import { useDeskData } from './useDeskData'
import './desk.css'

const attentionAction = { gate: 'Open gate', review: 'Review', pane: 'Show pane' }

function DeskHeader({ project, branch, today, files, hasHistory }: {
  project: Project; branch: string; today: number; files: number; hasHistory?: boolean
}) {
  const items = useAttentionItems(project.path, project.id)
  const runs = useAllNativeRuns()
  const fallback = hasHistory === undefined ? '' : hasHistory ? 'No conversations today.' : 'No conversations in this folder yet.'
  const sentence = greetingSentence(today, files, items.length) || fallback
  const source = (item: typeof items[number]) => {
    if (item.kind === 'pane') return paneWorkspaceName(item.targetId) ?? item.detail
    if (item.kind === 'gate') return item.targetId
    const provider = runs.get(item.id.slice('review:'.length))?.provider
    return provider ? `${provider} · ${item.detail}` : item.detail
  }
  return <>
    <header>
      <div className="desk-heading">
        <h1>{project.name}</h1>
        {branch && <code className="desk-branch"><span className="codicon codicon-git-branch" aria-hidden />{branch}</code>}
      </div>
      {sentence && <p>{sentence}</p>}
    </header>
    {items.length > 0 && <section aria-label="Needs you">
      <h2>Needs you</h2>
      <div className="desk-panel">
        {items.map(item => <button className="desk-row desk-attention" key={item.id} onClick={() => openAttentionItem(item)}>
          <span className={`codicon codicon-${item.kind === 'pane' ? 'terminal' : item.kind === 'gate' ? 'lock' : 'git-pull-request'}`} aria-hidden />
          <span>
            <small>{source(item)}</small>
            {item.label}
          </span>
          <strong>{attentionAction[item.kind]}</strong>
        </button>)}
      </div>
    </section>}
  </>
}

function Tickets({ snapshot, project, openTicket }: { snapshot: BdSnapshotState; project: Project; openTicket: (issue: Issue) => void }) {
  const [showInit, setShowInit] = useState(false)
  if (!snapshot.loaded) return null
  if (snapshot.noDb || (snapshot.error && !project.hasBeads)) return <section aria-label="Tickets">
    <button className="desk-link" aria-expanded={showInit} onClick={() => setShowInit(value => !value)}>Track work here with Beads</button>
    {showInit && <InitializeBeadsAction repoPath={project.path} compact />}
  </section>
  return <section aria-label="Tickets">
    <div className="desk-heading">
      <h2>Tickets {!snapshot.error && <small>· {snapshot.ready.length} ready</small>}</h2>
      <button className="desk-link" onClick={openNewRequestModal}>New request</button>
    </div>
    {snapshot.error ? <p role="alert">Could not read tickets.</p> : snapshot.ready.slice(0, 3).map(issue =>
      <button key={issue.id} className="desk-row desk-ticket" onClick={() => openTicket(issue)}>
        <code>{issue.id}</code><span>{issue.title}</span><span className="codicon codicon-chevron-right" aria-hidden />
      </button>)}
  </section>
}

export const Desk = memo(function Desk({ project, onSelectIssue }: { project: Project; onSelectIssue: (issue: Issue) => void }) {
  const { data, branch } = useDeskData(project.path, project.hasGit)
  const snapshot = useBdSnapshot(project.path)
  const note = useRef<HTMLInputElement>(null)
  const openTicket = useCallback((issue: Issue) => {
    onSelectIssue(issue)
    openDesignerView('requests')
  }, [onSelectIssue])
  const segments = useMemo(() => data ? ribbonSegments(data.summaries, snapshot.all, data.now) : [], [snapshot.all, data])
  const today = useMemo(() => segments.filter(event => event.kind === 'conversation').length, [segments])
  const start = data && !data.summaries.length && !data.changes.length && snapshot.loaded && !snapshot.all.length
  return <div className="desk" data-testid="designer-desk">
    <DeskHeader project={project} branch={branch} today={today} files={data?.changes.length ?? 0}
      hasHistory={data && !data.historyError ? data.summaries.length > 0 : undefined} />
    {!data && <p role="status">Reading this folder…</p>}
    {data?.historyError && <p role="alert">Could not read conversation history.</p>}
    {data?.previewError && <p role="alert">Could not preview the working tree.</p>}
    {start && <StartingBoard onFiles={() => { spawnFileNavTab(project.path); setSkin('terminal') }} onNote={() => note.current?.focus()} />}
    {data && <>
      <Conversations workspaceId={project.id} cwd={project.path} summaries={data.summaries} issues={snapshot.all} openTicket={openTicket} now={data.now} />
      <DeskChanges changes={data.changes} project={project} />
      <Today workspaceId={project.id} segments={segments} openTicket={openTicket} />
    </>}
    <DeskNotes workspaceId={project.id} inputRef={note} />
    <Tickets project={project} snapshot={snapshot} openTicket={openTicket} />
  </div>
})
