// A conversation drawn as a native chat: your prompts are compact right-hand
// bubbles, the agent's answers are open markdown beside a provider mark, tool
// calls are one-line pills, and injected context folds into a quiet card.
// Shared by Designer History, the Agents live tail and restored panes. The
// pure rules (what counts as injected, grouping, days, windowing) live in
// chatModel.ts. Colours come from the active theme variables.

import { copyText } from '../../lib/copyText'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MarkdownText } from '../LazyMarkdown'
import { ProviderMark, type ProviderMarkId } from '../ProviderMark'
import { highlightSegments } from '../../lib/find'
import { turnProse, type TranscriptTurn } from './transcripts'
import {
  TOOL_RUN_INLINE, dayLabel, dayStarts, groupBlocks, placeholderHeight, splitUserText, toolFailed, toolKind, toolNote,
  type ToolBlock, type ToolKind,
} from './chatModel'

export { groupBlocks }

/** Text with the search words wrapped in <mark>. Built from text nodes, so nothing in it is read as markup. */
export function Highlighted({ text, words }: { text: string; words?: string[] }) {
  if (!words?.length) return <>{text}</>
  return <>{highlightSegments(text, words).map((segment, index) => segment.match ? <mark key={index} className="bs-find-mark">{segment.text}</mark> : segment.text)}</>
}

/** A tool result that is a unified diff gets coloured lines; anything else stays plain. */
export function looksLikeDiff(text: string): boolean {
  return /^@@ .* @@/m.test(text) || (/^--- /m.test(text) && /^\+\+\+ /m.test(text)) || /^diff --git /m.test(text)
}

export function ResultBody({ text }: { text: string }) {
  if (!looksLikeDiff(text)) return <pre className="bs-chat-result">{text}</pre>
  return <pre className="bs-chat-result" data-testid="tool-diff">{text.split('\n').map((line, index) => {
    const kind = line.startsWith('@@') ? 'bs-diff-hunk'
      : line.startsWith('+') && !line.startsWith('+++') ? 'bs-diff-add'
      : line.startsWith('-') && !line.startsWith('---') ? 'bs-diff-del' : null
    return kind ? <span key={index} className={kind}>{line}</span> : <span key={index}>{line}{'\n'}</span>
  })}</pre>
}

const TOOL_ICON: Record<ToolKind, ReactNode> = {
  edit: <path d="M3 11.5V13h1.5l6.6-6.6-1.5-1.5L3 11.5zM11.9 3.6l.5-.5a1 1 0 011.4 1.4l-.5.5-1.4-1.4z" />,
  read: <path d="M3 3.5h5a2 2 0 012 2V13a1.5 1.5 0 00-1.5-1.5H3v-8zM13 3.5H8" />,
  shell: <path d="M3 4.5l3.5 3.5L3 11.5M8 12h5" />,
  search: <><circle cx="7" cy="7" r="3.5" /><path d="M9.8 9.8L13 13" /></>,
  web: <><circle cx="8" cy="8" r="5" /><path d="M3 8h10M8 3c2 1.6 2 8.4 0 10M8 3c-2 1.6-2 8.4 0 10" /></>,
  agent: <><circle cx="8" cy="5.5" r="2" /><path d="M3.5 13c.4-2.6 2-3.8 4.5-3.8s4.1 1.2 4.5 3.8" /></>,
  other: <path d="M9.5 2.5L4.5 9h3l-1 4.5 5-6.5h-3l1-4.5z" />,
}

function ToolIcon({ kind }: { kind: ToolKind }) {
  return <svg className="bs-chat-tool-icon" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{TOOL_ICON[kind]}</svg>
}

/** One tool call: a single pill, "icon Name target · note", that opens to its result. */
function ToolLine({ tool, words }: { tool: ToolBlock; words?: string[] }) {
  const note = toolNote(tool)
  const failed = toolFailed(tool)
  return <details className={`bs-chat-tool${failed ? ' bs-chat-tool--failed' : ''}`} data-testid="tool-group">
    <summary>
      <ToolIcon kind={toolKind(tool.name)} />
      <span className="bs-chat-tool-name">{tool.name}</span>{' '}
      <span className="bs-chat-tool-target"><Highlighted text={tool.summary} words={words} /></span>
      {note && <span className="bs-chat-tool-note"> {'\u00B7'} {note}</span>}
    </summary>
    {tool.summary && <pre className="bs-chat-result bs-chat-input">{tool.summary}</pre>}
    {tool.result && <ResultBody text={tool.result} />}
  </details>
}

/** Up to two calls show as their own pills; a longer run folds behind one line like "5 tool calls". */
export function ToolGroup({ tools, words }: { tools: ToolBlock[]; words?: string[] }) {
  if (tools.length <= TOOL_RUN_INLINE) return <>{tools.map((tool, index) => <ToolLine key={index} tool={tool} words={words} />)}</>
  const names = [...new Set(tools.map(tool => tool.name))]
  const failed = tools.filter(toolFailed).length
  // A search that matched something inside the run opens it, so the mark is visible.
  const open = Boolean(words?.length) && tools.some(tool => words!.every(word => `${tool.name} ${tool.summary}`.toLowerCase().includes(word.toLowerCase())))
  return <details className="bs-chat-tool bs-chat-tool-run" data-testid="tool-run" open={open || undefined}>
    <summary>
      <ToolIcon kind="other" />
      <span className="bs-chat-tool-name">{tools.length} tool calls</span>{' '}
      <span className="bs-chat-tool-target">{names.slice(0, 3).join(', ')}{names.length > 3 ? '\u2026' : ''}</span>
      {failed > 0 && <span className="bs-chat-tool-note"> {'\u00B7'} {failed} failed</span>}
    </summary>
    <div className="bs-chat-tool-list">{tools.map((tool, index) => <ToolLine key={index} tool={tool} words={words} />)}</div>
  </details>
}

/** "14:05" today, "Mon 14:05" this week, a date before that. Null for a missing or unreadable stamp. */
export function turnTime(at: string | null, now = Date.now()): string | null {
  if (!at) return null
  const date = new Date(at)
  const ms = date.getTime()
  if (Number.isNaN(ms)) return null
  const clock = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const age = now - ms
  if (age < 86_400_000 && new Date(now).getDate() === date.getDate()) return clock
  if (age < 6 * 86_400_000) return `${date.toLocaleDateString([], { weekday: 'short' })} ${clock}`
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function PinIcon() { return <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9.5 2.5l4 4-2 .8-2.2 2.2.4 2.5-1 1-2.6-2.6-3.4 3.4M6 6.5l.8-.9 2.7-.1" /></svg> }
function ForkIcon() { return <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="4.5" cy="3.5" r="1.5" /><circle cx="11.5" cy="3.5" r="1.5" /><circle cx="8" cy="12.5" r="1.5" /><path d="M4.5 5v1.5c0 1 .8 1.5 1.8 1.5h3.4c1 0 1.8-.5 1.8-1.5V5M8 8v3" /></svg> }

/** Context the CLI injected into a "you" turn, folded behind one subtle line. It opens by itself when a search matches inside it. */
function MetaCard({ label, parts, words }: { label: string; parts: string[]; words?: string[] }) {
  const text = parts.join('\n\n')
  const matches = Boolean(words?.length) && words!.every(word => text.toLowerCase().includes(word.toLowerCase()))
  return <details className="bs-chat-meta" data-testid="chat-meta" open={matches || undefined}>
    <summary>{label}</summary>
    <pre className="bs-chat-result"><Highlighted text={text} words={words} /></pre>
  </details>
}

/**
 * One turn as a chat message. Your prompts are right-hand bubbles (time and
 * the Fork / Pin icons appear on hover), the agent's answer is markdown beside
 * its provider mark, tool calls are pills, reasoning is a dim line, injected
 * context folds into a card, and file names open in the editor when
 * `onOpenFile` or `onOpenPath` is given.
 */
export function TurnView({ turn, pinned, onPin, onFork, onOpenFile, onOpenPath, agentLabel = 'Agent', provider, highlight }: {
  turn: TranscriptTurn
  pinned?: boolean
  onPin?: () => void
  /** Offered on your own prompts: fork the session into a new split. */
  onFork?: () => void
  onOpenFile?: (path: string) => void
  /** Command+click on a path in the text; carries the :line:col when there is one. */
  onOpenPath?: (path: string, line: number | null, col: number | null) => void
  agentLabel?: string
  provider?: ProviderMarkId
  /** Search words to mark in the text. */
  highlight?: string[]
}) {
  const user = turn.role === 'user'
  const time = turnTime(turn.at)
  const openPath = onOpenPath ?? (onOpenFile ? (path: string) => onOpenFile(path) : undefined)

  // Split your text into what you typed and what the CLI injected.
  const meta: string[] = []
  let metaLabel = ''
  const groups = groupBlocks(turn.blocks).flatMap(group => {
    if (group.kind !== 'text' || !user) return [group]
    const split = splitUserText(group.text)
    if (split.meta.length) { meta.push(...split.meta); metaLabel ||= split.label }
    return split.body ? [{ kind: 'text' as const, text: split.body }] : []
  })
  const metaCard = meta.length > 0 ? <MetaCard label={metaLabel} parts={meta} words={highlight} /> : null
  if (user && groups.length === 0 && metaCard && turn.files.length === 0) {
    return <article className="bs-chat-turn bs-chat-meta-turn" data-role="meta" aria-label="Injected context">{metaCard}</article>
  }

  const prose = groups.flatMap(group => group.kind === 'text' ? [group.text] : []).join('\n\n') || turnProse(turn)
  const canFork = user && onFork
  const canPin = !user && prose && onPin
  return <article className={`bs-chat-turn ${user ? 'bs-chat-user' : 'bs-chat-assistant'}`} data-role={turn.role} aria-label={user ? 'You' : agentLabel}>
    {!user && <span className="bs-chat-avatar" aria-hidden title={agentLabel}>{provider ? <ProviderMark id={provider} size={14} /> : agentLabel.slice(0, 1)}</span>}
    <div className="bs-chat-main">
      {metaCard}
      {turn.thinking > 0 && <div className="bs-chat-thinking">Thought{turn.thinking > 1 ? ` \u00D7${turn.thinking}` : ''}</div>}
      {groups.map((group, index) => group.kind === 'text'
        ? <div key={index} className={user ? 'bs-chat-bubble' : 'bs-chat-prose'}><MarkdownText text={group.text} highlight={highlight} onOpenPath={openPath} /></div>
        : <ToolGroup key={index} tools={group.tools} words={highlight} />)}
      {turn.files.length > 0 && <p className="bs-chat-files">Changed: {turn.files.map(file => onOpenFile
        ? <button key={file} className="bs-chat-file bs-chat-file-button" title={`Open ${file.split('/').pop()} in your editor`} onClick={() => onOpenFile(file)}>{file.split('/').slice(-2).join('/')}</button>
        : <code key={file} className="bs-chat-file">{file.split('/').slice(-2).join('/')}</code>)}</p>}
      {(time || canFork || canPin || prose) && <div className="bs-chat-actions">
        {time && <time className="bs-chat-time" dateTime={turn.at ?? undefined}>{time}</time>}
        {canFork && <button className="bs-chat-act" onClick={onFork} aria-label="Fork here" title="Fork the whole session into a new split (the CLIs cannot fork at one message)"><ForkIcon /></button>}
        {prose && <button className="bs-chat-act" onClick={() => copyText(prose)} aria-label={user ? 'Copy this prompt' : 'Copy this answer'} title="Copy as Markdown"><span className="codicon codicon-copy" aria-hidden /></button>}
        {canPin && <button className={`bs-chat-act${pinned ? ' bs-chat-act--on' : ''}`} onClick={onPin} aria-label="Pin this answer" aria-pressed={Boolean(pinned)} title="Keep this in Pinned, to type into a prompt later"><PinIcon /></button>}
      </div>}
    </div>
  </article>
}

/** "Today", "Yesterday" or a date, between turns of different days. */
export function DayDivider({ at }: { at: string }) {
  return <div className="bs-chat-day" role="separator" data-testid="chat-day"><span>{dayLabel(at)}</span></div>
}

/**
 * Draws a turn only while it is near the viewport. Far away it is an empty box
 * of its last measured height, so a long conversation keeps its scroll length
 * without paying for markdown it is not showing. With no IntersectionObserver
 * (tests, old webviews) every turn is drawn.
 */
export function LazyTurn({ eager, children }: { eager: boolean; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null)
  const height = useRef<number | null>(null)
  const supported = typeof IntersectionObserver !== 'undefined'
  const [near, setNear] = useState(eager || !supported)
  useEffect(() => {
    const element = slot.current
    if (!element || !supported) return
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting && element.offsetHeight > 0 && near) height.current = element.offsetHeight
        setNear(entry.isIntersecting)
      }
    }, { rootMargin: '1200px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [supported, near])
  useEffect(() => { if (near && slot.current?.offsetHeight) height.current = slot.current.offsetHeight })
  return <div ref={slot} className="bs-chat-slot" style={near ? undefined : { height: placeholderHeight(height.current, 0) }}>{near ? children : null}</div>
}

/**
 * A whole conversation: turns with day separators, the long tail windowed.
 * `lazy` turns on offscreen skipping (leave it off while searching: the find
 * box counts marks in the page, so every turn must exist).
 */
export function ChatThread({ turns, firstIndex = 0, lazy = false, eagerTail = 14, renderTurn }: {
  turns: TranscriptTurn[]
  /** Index of turns[0] in the full conversation, so keys and day starts stay stable when older turns are folded. */
  firstIndex?: number
  lazy?: boolean
  eagerTail?: number
  renderTurn: (turn: TranscriptTurn, index: number) => ReactNode
}) {
  const starts = dayStarts(turns)
  return <>{turns.map((turn, i) => {
    const index = firstIndex + i
    const at = starts.get(i)
    return <div key={`${turn.at ?? ''}:${index}:${turn.role}`} className="bs-chat-slot-wrap">
      {at && <DayDivider at={at} />}
      {lazy ? <LazyTurn eager={i >= turns.length - eagerTail}>{renderTurn(turn, index)}</LazyTurn> : renderTurn(turn, index)}
    </div>
  })}</>
}
