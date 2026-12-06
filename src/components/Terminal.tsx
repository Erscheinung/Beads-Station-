import { useEffect, useRef, useState } from 'react'
import { disposeTerminalSession, getTerminalSession, type PersistedTerminalScreen, type TerminalSession } from '../lib/terminalSessions'
import { useThemePaletteId } from '../state/theme'
import { keepScrolledHome } from '../lib/composition'
import 'xterm/css/xterm.css'

/** A view of a session. Unmounting the view never replaces its shell or screen. */
export function Terminal({ paneId, cwd, theme, onSpawn, onScreen, focused, insert, viewEpoch }: {
  paneId: string
  cwd: string
  /** The pane's own theme id; absent follows the app theme. */
  theme?: string
  onSpawn: (paneId: string, ptyId: number) => void
  onScreen?: (paneId: string, screen: PersistedTerminalScreen) => void
  focused: boolean
  insert: boolean
  viewEpoch: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const sessionRef = useRef<TerminalSession | null>(null)
  const [phase, setPhase] = useState('starting')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const paletteId = useThemePaletteId()
  const themeRef = useRef(theme)
  themeRef.current = theme

  useEffect(() => {
    const element = host.current!
    const session = getTerminalSession(paneId, cwd, onSpawn, onScreen)
    sessionRef.current = session
    session.setPaneTheme(themeRef.current ?? null)
    session.attach(element)
    const update = () => { setPhase(session.phase); setError(session.error) }
    update()
    const unsubscribe = session.subscribe(update)
    const resize = new ResizeObserver(() => session.resize(element))
    resize.observe(element)
    return () => {
      unsubscribe()
      resize.disconnect()
      session.detach(element)
      sessionRef.current = null
    }
  }, [paneId, cwd, onSpawn, onScreen, attempt])
  useEffect(() => {
    sessionRef.current?.setPaneTheme(theme ?? null)
    sessionRef.current?.applyTheme()
  }, [paletteId, theme])
  const wrapper = useRef<HTMLDivElement>(null)
  useEffect(() => wrapper.current ? keepScrolledHome(wrapper.current) : undefined, [])
  useEffect(() => {
    if (focused && insert) sessionRef.current?.focus()
  }, [focused, insert, phase, attempt, viewEpoch])

  return <div ref={wrapper} data-terminal-pane={paneId} data-terminal-phase={phase} style={{ width: '100%', height: '100%', position: 'relative' }}>
    <div ref={host} style={{ width: '100%', height: '100%' }} />
    {(phase === 'error' || phase === 'exited') && <div role={phase === 'error' ? 'alert' : 'status'} style={{ position: 'absolute', bottom: 8, left: 8, right: 8, padding: 8, background: 'var(--bs-bg-elev)', color: 'var(--bs-fg)', fontSize: 12 }}>
      {error ?? 'Shell exited.'} <button onClick={() => { disposeTerminalSession(paneId); setAttempt(n => n + 1) }}>Restart terminal</button>
    </div>}
  </div>
}
