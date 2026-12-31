import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { __resetCharmPreferencesForTest, setCharmPreferences } from '../../state/charmPreferences'
import { activeTerminalPaneId } from '../../state/termPanes'
import { noteAgentEvent } from '../../state/charmSignals'
import { CatLayer } from '../CatLayer'
import { CharmHost } from '../CharmHost'
import { CatMenu } from '../CatMenu'

vi.mock('../../lib/terminalSessions', () => ({ findTerminalSession: vi.fn() }))
vi.mock('./paint', () => ({ painter: () => ({ prepare: vi.fn(), draw: vi.fn() }) }))

beforeEach(() => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  setCharmPreferences({ cat: false, idle: false })
})
afterEach(() => {
  cleanup()
  __resetCharmPreferencesForTest()
  vi.restoreAllMocks()
})

it('opens on demand with both switches off, pauses, replays and releases keyboard capture', async () => {
  const view = render(<><textarea /><CharmHost /></>)
  const shell = view.getByRole('textbox')
  shell.focus()
  fireEvent(window, new Event('charm:games'))
  await view.findByRole('dialog', { name: 'Cat games' })
  fireEvent.keyDown(window, { key: '1' })
  await view.findByTestId('charm-game')
  expect(window.__bsGame?.running).toBe(true)
  expect(fireEvent.keyDown(window, { key: 'a' })).toBe(false)
  expect(fireEvent.keyDown(window, { key: 'a', metaKey: true })).toBe(true)
  act(() => window.__bsGame?.step(60))
  const score = window.__bsGame!.score
  expect(score).toBeGreaterThan(0)
  fireEvent.blur(window)
  expect(window.__bsGame?.running).toBe(false)
  act(() => window.__bsGame?.step(60))
  expect(window.__bsGame!.score).toBe(score)
  fireEvent.keyDown(window, { key: ' ' })
  act(() => window.__bsGame?.step(4500))
  expect(view.getByText('Again (Space)')).toBeVisible()
  fireEvent.keyDown(window, { key: ' ' })
  expect(window.__bsGame!.score).toBe(0)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(view.queryByTestId('charm-game')).toBeNull()
  expect(window.__bsGame).toBeUndefined()
  expect(shell).toHaveFocus()
  expect(fireEvent.keyDown(window, { key: 'a' })).toBe(true)
})

it('pauses a stationary bead for the focused pane even when there is no notification dot', async () => {
  const view = render(<CharmHost />)
  fireEvent(window, new Event('charm:games'))
  await view.findByRole('dialog', { name: 'Cat games' })
  fireEvent.keyDown(window, { key: '2' })
  await view.findByTestId('charm-game')
  expect(window.__bsGame?.name).toBe('Bead Catch')
  act(() => noteAgentEvent(activeTerminalPaneId(), 'waiting'))
  expect(view.getByText(/needs you. Enter to go there/)).toBeVisible()
  expect(window.__bsGame?.running).toBe(false)
  fireEvent.keyDown(window, { key: ' ' })
  expect(window.__bsGame?.running).toBe(true)
  act(() => setCharmPreferences({ reduceAll: true }))
  expect(window.__bsGame).toBeUndefined()
  expect(view.container).toBeEmptyDOMElement()
})

it('opens the menu only on the second pet in a pair', () => {
  const view = render(<CatLayer coat="grey" />)
  const pet = () => fireEvent(window, new CustomEvent('cat:clicked', { detail: { x: 60, y: 120 } }))
  pet()
  expect(view.queryByRole('menu')).toBeNull()
  pet()
  expect(view.getByRole('menu')).toBeVisible()
  fireEvent.keyDown(window, { key: 'Escape' })
  pet()
  expect(view.queryByRole('menu')).toBeNull()
})

it('shows an explicit scene once, then respects the master switch', async () => {
  const view = render(<CharmHost />)
  fireEvent(window, new CustomEvent('charm:scene', { detail: { id: 'bonsai' } }))
  expect(await view.findByTestId('charm-idle')).toHaveAttribute('data-scene', 'bonsai')
  fireEvent.keyDown(window, { key: 'a' })
  expect(view.queryByTestId('charm-idle')).toBeNull()
  act(() => setCharmPreferences({ reduceAll: true }))
  fireEvent(window, new Event('charm:scene'))
  fireEvent(window, new Event('charm:games'))
  expect(view.container).toBeEmptyDOMElement()
})

it('navigates the cat menu and scene list by keyboard and returns focus', () => {
  const play = vi.fn(), close = vi.fn()
  const input = document.createElement('input')
  document.body.append(input)
  input.focus()
  const view = render(<CatMenu coat="ginger" pointing={false} action={vi.fn()} close={close} point={{ x: 70, y: 300 }} play={play} />)
  expect(view.getByRole('menuitemradio', { name: 'ginger' })).toHaveAttribute('aria-checked', 'true')
  fireEvent.keyDown(window, { key: 'ArrowDown' })
  expect(view.getByText('Pet')).toHaveFocus()
  fireEvent.click(view.getByText('Show a scene'))
  fireEvent.keyDown(window, { key: 'ArrowDown' })
  expect(view.getByText('Aquarium')).toHaveFocus()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(close).toHaveBeenCalledOnce()
  view.unmount()
  expect(input).toHaveFocus()
  input.remove()
})
