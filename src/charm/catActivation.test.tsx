import { fireEvent, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CatLayer } from './CatLayer'

vi.mock('./cat', async importOriginal => {
  const cat = await importOriginal<typeof import('./cat')>()
  return {
    ...cat,
    createCat: (now: number) => ({ ...cat.createCat(now, Math.random), mode: 'sit', until: now + 5000 }),
  }
})

it('pets the cat and reports the click coordinates, but never reports a drag', () => {
  vi.stubGlobal('PointerEvent', MouseEvent)
  const clicked = vi.fn()
  window.addEventListener('cat:clicked', clicked)
  try {
    const view = render(<CatLayer coat="grey" />)
    const cat = view.getByTestId('charm-cat')
    expect(cat).toHaveAttribute('data-coat', 'grey')
    fireEvent.pointerDown(cat, { button: 0, clientX: 40, clientY: 80 })
    fireEvent.pointerUp(window)
    expect(cat).toHaveAttribute('data-mode', 'purr')
    expect(clicked).toHaveBeenCalledWith(expect.objectContaining({ detail: { x: 40, y: 80 } }))
    fireEvent.pointerDown(cat, { button: 0, clientX: 40, clientY: 80 })
    fireEvent.pointerMove(window, { buttons: 1, clientX: 150, clientY: 80 })
    fireEvent.pointerUp(window)
    expect(clicked).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
    window.removeEventListener('cat:clicked', clicked)
  }
})
