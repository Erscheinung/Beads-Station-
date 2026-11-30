import { beforeEach, describe, expect, it } from 'vitest'
import {
  __resetPaneTranscriptForTest, isTranscriptOpen, setTranscriptRatio, toggleTranscript, transcriptRatio, transcriptTarget,
  DEFAULT_TRANSCRIPT_RATIO, MAX_TRANSCRIPT_RATIO, MIN_TRANSCRIPT_RATIO,
} from './paneTranscript'

const ID = 'aaaa1111-0000-4000-8000-000000000001'

describe('pane transcript store', () => {
  beforeEach(() => __resetPaneTranscriptForTest())

  it('toggles per pane and starts closed', () => {
    expect(isTranscriptOpen('p1')).toBe(false)
    toggleTranscript('p1')
    expect(isTranscriptOpen('p1')).toBe(true)
    expect(isTranscriptOpen('p2')).toBe(false)
    toggleTranscript('p1')
    expect(isTranscriptOpen('p1')).toBe(false)
  })

  it('keeps the width per pane inside its bounds', () => {
    expect(transcriptRatio('p1')).toBe(DEFAULT_TRANSCRIPT_RATIO)
    setTranscriptRatio('p1', 0.01)
    expect(transcriptRatio('p1')).toBe(MIN_TRANSCRIPT_RATIO)
    setTranscriptRatio('p1', 5)
    expect(transcriptRatio('p1')).toBe(MAX_TRANSCRIPT_RATIO)
    expect(transcriptRatio('p2')).toBe(DEFAULT_TRANSCRIPT_RATIO)
  })

  it('needs a live pane with a known session', () => {
    expect(transcriptTarget({ agentCli: 'claude', agentSessionId: ID })).toEqual({ cli: 'claude', sessionId: ID })
    expect(transcriptTarget({ agentCli: 'claude' })).toBeNull()
    expect(transcriptTarget({ agentSessionId: ID })).toBeNull()
    expect(transcriptTarget({ agentCli: 'codex', agentSessionId: ID, restored: true })).toBeNull()
  })
})
