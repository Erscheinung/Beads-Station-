// An agent CLI session ended in a pane (0.2.7): its CLI left the foreground
// (you quit Claude/Codex/Gemini and are back at the shell) or its pane was
// closed. termPanes reports it; listeners decide what to offer. Reporting
// starts nothing.

export interface AgentSessionEnd {
  paneId: string
  cli: 'claude' | 'codex' | 'gemini'
  /** The exact conversation, when the pane had learned it. */
  sessionId: string | null
  cwd: string
  reason: 'exited' | 'closed'
}

const listeners = new Set<(end: AgentSessionEnd) => void>()

export function noteAgentSessionEnded(end: AgentSessionEnd): void {
  listeners.forEach(listener => listener(end))
}

export function subscribeAgentSessionEnds(listener: (end: AgentSessionEnd) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
