import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MarkdownText } from '../RenderItems'
import { ChatThread, TurnView } from './ConversationView'
import type { TranscriptTurn } from './transcripts'

const turn = (role: 'user' | 'assistant', text: string, extra: Partial<TranscriptTurn> = {}): TranscriptTurn =>
  ({ role, at: null, blocks: [{ kind: 'text', text }], files: [], thinking: 0, ...extra })

describe('chat markdown safety', () => {
  it('renders no raw HTML, script, handlers or javascript: links', () => {
    const { container } = render(<MarkdownText text={'<img src=x onerror="window.__p=1"><script>window.__p=2</script>\n\n[x](javascript:alert(1))\n\n<b onclick="x()">hi</b>'} />)
    expect(container.querySelector('script, img')).toBeNull()
    expect(container.innerHTML).not.toMatch(/onerror|onclick/i)
    const href = container.querySelector('a')?.getAttribute('href') ?? ''
    expect(href).not.toMatch(/^javascript:/i)
  })
  it('renders headings, tables, lists and a copy button on fenced code', () => {
    const { container } = render(<MarkdownText text={'## Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- one\n  - nested\n\n```ts\nconst x = 1\n```'} />)
    expect(container.querySelector('h2')?.textContent).toBe('Title')
    expect(container.querySelector('table td')?.textContent).toBe('1')
    expect(container.querySelector('li li')?.textContent).toBe('nested')
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })
  it('opens an inline path on Command+click only', () => {
    const open = vi.fn()
    render(<MarkdownText text={'see `src/App.tsx:12` and `npm test`'} onOpenPath={open} />)
    const path = screen.getByText('src/App.tsx:12')
    fireEvent.click(path)
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(path, { metaKey: true })
    expect(open).toHaveBeenCalledWith('src/App.tsx', 12, null)
    fireEvent.click(screen.getByText('npm test'), { metaKey: true })
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('TurnView', () => {
  it('folds a continued-session summary into one card, not a bubble', () => {
    const { container } = render(<TurnView turn={turn('user', 'This session is being continued from a previous conversation. Summary: lots')} />)
    expect(container.querySelector('[data-role="meta"]')).not.toBeNull()
    expect(container.querySelector('.bs-chat-bubble')).toBeNull()
    expect(screen.getByText('Continued from an earlier conversation')).toBeTruthy()
  })
  it('renders a prompt as a markdown bubble with hover actions', async () => {
    const fork = vi.fn()
    const { container } = render(<TurnView turn={turn('user', 'make it **bold**', { at: '2026-12-06T10:00:00' })} onFork={fork} />)
    // The markdown pipeline is loaded lazily; plain text shows until it arrives.
    await waitFor(() => expect(container.querySelector('.bs-chat-bubble strong')?.textContent).toBe('bold'))
    fireEvent.click(screen.getByRole('button', { name: 'Fork here' }))
    expect(fork).toHaveBeenCalled()
  })
  it('groups three tool calls behind one pill and keeps two as pills', () => {
    const tools = (_n: number) => ({ kind: 'tool' as const, name: 'Bash', summary: 'npm test', result: 'exit code 0' })
    const many = render(<TurnView turn={{ ...turn('assistant', ''), blocks: [tools(1), tools(2), tools(3)] }} />)
    expect(many.container.querySelectorAll('[data-testid="tool-run"]')).toHaveLength(1)
    expect(many.container.textContent).toContain('3 tool calls')
    many.unmount()
    const few = render(<TurnView turn={{ ...turn('assistant', ''), blocks: [tools(1), tools(2)] }} />)
    expect(few.container.querySelectorAll('[data-testid="tool-group"]')).toHaveLength(2)
    expect(few.container.textContent).toContain('exit 0')
  })
})

describe('ChatThread', () => {
  it('draws every turn (no IntersectionObserver here) with a day separator per day', () => {
    const turns = [turn('user', 'a', { at: '2026-12-05T10:00:00' }), turn('assistant', 'b', { at: '2026-12-06T10:00:00' }), turn('user', 'c', { at: '2026-12-06T11:00:00' })]
    const { container } = render(<ChatThread turns={turns} lazy renderTurn={t => <TurnView turn={t} />} />)
    expect(container.querySelectorAll('article')).toHaveLength(3)
    expect(container.querySelectorAll('[data-testid="chat-day"]')).toHaveLength(2)
  })
})
