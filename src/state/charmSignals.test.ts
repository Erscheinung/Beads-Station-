import { beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetCharmSignalsForTest, isHeavyOutput, lastAgentEvent, lastOutputAtOf, noteAgentEvent, noteTerminalOutput, noteUserInput, subscribeOutputPulse, subscribePaneEvents } from './charmSignals'

beforeEach(() => __resetCharmSignalsForTest())

describe('charm signals', () => {
  it('records output per pane, and ignores echo of typing', () => {
    noteUserInput(1000)
    noteTerminalOutput('a', 1100)
    expect(lastOutputAtOf('a')).toBe(0)
    noteTerminalOutput('a', 1300)
    expect(lastOutputAtOf('a')).toBe(1300)
  })
  it('pulses listeners at most once a second', () => {
    const pulse = vi.fn()
    subscribeOutputPulse(pulse)
    for (let t = 2000; t < 3900; t += 10) noteTerminalOutput('a', t)
    expect(pulse.mock.calls.length).toBeLessThanOrEqual(2)
    expect(pulse).toHaveBeenCalled()
  })
  it('calls output heavy only for a burst, and not once it stops', () => {
    for (let i = 0; i < 40; i++) noteTerminalOutput('a', 5000 + i * 10)
    expect(isHeavyOutput(5500)).toBe(true)
    expect(isHeavyOutput(9000)).toBe(false)
    __resetCharmSignalsForTest()
    for (let i = 0; i < 5; i++) noteTerminalOutput('a', 5000 + i * 100)
    expect(isHeavyOutput(5600)).toBe(false)
  })
  it('delivers pane events and remembers the last one', () => {
    const seen = vi.fn()
    const off = subscribePaneEvents(seen)
    noteAgentEvent('p1', 'waiting', 42)
    expect(seen).toHaveBeenCalledWith({ paneId: 'p1', kind: 'waiting', at: 42 })
    expect(lastAgentEvent('p1')?.kind).toBe('waiting')
    off()
    noteAgentEvent('p1', 'done', 43)
    expect(seen).toHaveBeenCalledTimes(1)
  })
})
