import { plainText } from '../../lib/plainMarkdown'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { AnsiLine } from '../../lib/ansiScreen'
import { MarkdownText } from '../LazyMarkdown'
import {
  formatDuration, groupTitle, shortPath, stepFailed, stepStatus,
  type DigestStep, type TimelineNode, type ToolKind,
} from '../../state/headlessSummary'
import { openFile } from './Changes'

const WINDOW = 60
const icons: Record<ToolKind, string> = {
  read: 'book', edit: 'edit', command: 'terminal', search: 'search', web: 'globe',
  agent: 'person', plan: 'checklist', other: 'tools',
}

const verbs: Record<ToolKind, string> = {
  read: 'Read', edit: 'Edit', command: 'Run', search: 'Search', web: 'Look up',
  agent: 'Delegate', plan: 'Plan', other: 'Use',
}

function Time({ at, end }: { at?: string; end?: string }) {
  const start = Date.parse(at ?? '')
  const finish = Date.parse(end ?? '')
  if (!Number.isFinite(start)) return null
  const elapsed = finish - start
  const label = elapsed >= 0 ? (elapsed < 1000 ? `${elapsed} ms` : formatDuration(elapsed))
    : new Date(start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return <time title={at} dateTime={at}>{label}</time>
}

function Icon({ name }: { name: string }) {
  return <span className={`codicon codicon-${name}`} aria-hidden />
}

interface Context { alive: boolean; newest: boolean; cwd: string | null }

const ToolRow = memo(function ToolRow({ step, alive, newest, cwd }: Context & { step: DigestStep }) {
  const [open, setOpen] = useState(false)
  const { event, result, info } = step
  const status = stepStatus(step, { alive, isNewest: newest })
  const failed = status === 'failed'
  const badge = failed ? result?.exitCode ? `exit ${result.exitCode}` : 'failed'
    : status === 'running' ? 'running' : status === 'unfinished' ? 'no result' : ''
  const path = info.files.length === 1 ? info.files[0] : null
  const target = path ? shortPath(path, 70, cwd) : info.target || event.label
  const verb = info.kind === 'other' && info.target ? event.label : verbs[info.kind]
  const input = event.input || event.text
  return (
    <div className={`bs-hw-toolwrap${failed ? ' is-failed' : ''}`} data-status={status}>
      <button type="button" className="bs-hw-toolrow" aria-expanded={open} onClick={e => {
        if (path && (e.metaKey || e.ctrlKey)) openFile(path, cwd)
        else setOpen(!open)
      }}>
        <Icon name={icons[info.kind]} />
        <strong>{verb || 'Use'}</strong>
        <code className="bs-hw-target" title={path ?? target}>{target}</code>
        {badge && <span className="bs-hw-badge">{badge}</span>}
        <Time at={event.at} end={result?.at} />
        <Icon name={open ? 'chevron-down' : 'chevron-right'} />
      </button>
      {open && <div className="bs-hw-detail">
        {event.label && <strong>{event.label}</strong>}
        {input && <pre aria-label="Tool input">{input}</pre>}
        {event.diff && event.diff !== input && <pre aria-label="Patch">{event.diff}</pre>}
        {result?.exitCode != null && <span>Exit code {result.exitCode}</span>}
        {result?.text ? <pre aria-label="Tool output">{result.text}</pre> : <p>No output reported.</p>}
      </div>}
    </div>
  )
})

function Group({ node, alive, newest, cwd }: Context & { node: Extract<TimelineNode, { type: 'group' }> }) {
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(WINDOW)
  const { steps } = node
  const last = steps[steps.length - 1]
  if (steps.length === 1) return <ToolRow step={last} alive={alive} newest={newest} cwd={cwd} />
  const running = steps.some(step => stepStatus(step, { alive, isNewest: newest && step === last }) === 'running')
  const failed = steps.filter(stepFailed).length
  const title = node.family === 'edit' && (failed || (!running && steps.some(s => !s.result)))
    ? `${steps.length} edit attempts` : groupTitle(steps, running)
  return (
    <div className="bs-hw-group" data-testid="headless-group" data-family={node.family}>
      <button type="button" className="bs-hw-grouphead" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={icons[last.info.kind]} />
        <strong className="bs-hw-target">{title}</strong>
        {failed > 0 && <span className="bs-hw-error">{failed} failed</span>}
        <Time at={steps[0].event.at} />
        <Icon name={open ? 'chevron-down' : 'chevron-right'} />
      </button>
      {open && <div className="bs-hw-groupbody">
        {steps.length > limit && <button type="button" onClick={() => setLimit(limit + WINDOW)}>Show earlier calls</button>}
        {steps.slice(-limit).map(step => <ToolRow key={step.key} step={step} alive={alive} newest={newest && step === last} cwd={cwd} />)}
      </div>}
    </div>
  )
}

const Row = memo(function Row({ node, ...ctx }: Context & { node: TimelineNode }) {
  const [open, setOpen] = useState(false)
  if (node.type === 'group') return <Group node={node} {...ctx} />
  const { event, type } = node
  const thinking = type === 'thinking'
  const label = event.label || (thinking ? 'Thinking' : type === 'text' ? 'Reply' : type === 'ansi' ? 'Output' : type === 'result' ? 'Result' : 'Status')
  return (
    <div className={thinking ? 'bs-hw-thinking' : ''}>
      <button type="button" className="bs-hw-toolrow" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={thinking ? 'lightbulb' : type === 'ansi' ? 'terminal' : 'comment'} />
        <strong>{label}</strong>
        <span className={`bs-hw-target${thinking ? ' bs-hw-thinking-preview' : ''}`}>
          {type === 'ansi' ? <AnsiLine text={event.text} /> : plainText(event.text)}
        </span>
        <Time at={event.at} />
        <Icon name={open ? 'chevron-down' : 'chevron-right'} />
      </button>
      {open && <div className="bs-hw-detail">
        {thinking ? <p className="bs-hw-thinking-body">{event.text}</p>
          : type === 'ansi' ? <pre><AnsiLine text={event.text} /></pre> : <MarkdownText text={event.text} />}
      </div>}
    </div>
  )
})

interface ActivityProps {
  nodes: TimelineNode[]
  dropped: number
  tools: number
  alive: boolean
  cwd: string | null
}

export function Activity({ nodes, dropped, tools, alive, cwd }: ActivityProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState<number | null>(null)
  const [limit, setLimit] = useState(WINDOW)
  const tail = Math.max(0, nodes.length - limit)
  // Keep the first mounted key stable while reading back through a busy stream.
  const first = anchor === null ? tail : Math.max(0, nodes.findIndex(node => node.key >= anchor))
  const latest = nodes[nodes.length - 1]
  const jump = () => {
    setAnchor(null)
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(() => {
    if (anchor === null) jump()
  }, [nodes, anchor])
  return (
    <>
      <div className="bs-hw-body" ref={scroller} tabIndex={0} aria-label="Activity" data-testid="headless-timeline"
        onScroll={e => {
          const el = e.currentTarget
          if (el.scrollHeight - el.scrollTop - el.clientHeight <= 12) setAnchor(null)
          else if (anchor === null) setAnchor(nodes[first]?.key ?? null)
        }}>
        {tools > 0 && <p className="bs-hw-muted">{tools} tool {tools === 1 ? 'call' : 'calls'}</p>}
        {dropped > 0 && <p data-testid="headless-earlier">{dropped} earlier events not kept</p>}
        {first > 0 && <button type="button" className="bs-hw-earlier" onClick={() => {
          setAnchor(nodes[Math.max(0, first - WINDOW)].key)
          setLimit(nodes.length - first + WINDOW)
        }}>Show earlier ({first})</button>}
        {!nodes.length && <p>No activity reported.</p>}
        <div className="bs-hw-rail">
          {nodes.slice(first, first + limit).map(node => <Row key={node.key} node={node} alive={alive} cwd={cwd} newest={node === latest} />)}
        </div>
      </div>
      {anchor !== null && <button type="button" className="bs-hw-jump" onClick={jump}>Jump to latest</button>}
    </>
  )
}
