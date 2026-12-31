import { expect, it } from 'vitest'
import { buildLevel } from './level'

it('keeps repeated runs in real cell positions and clips hidden rows and columns', () => {
  const level = buildLevel(600, 440, [
    { left: 75, y: 155, cell: 7.5, text: '  foo    foo' },
    { left: -10, y: 275, cell: 10, text: 'bar' },
    { left: 30, y: 500, cell: 10, text: 'hidden' },
  ])
  expect(level.ledges.filter(l => l.word)).toMatchObject([
    { x: 0, end: 20, y: 275 }, { x: 90, end: 112.5, y: 155 }, { x: 142.5, end: 165, y: 155 },
  ])
})

it('recognises red text and whole error lines, leaves safe words alone, and uses the split seam', () => {
  const rows = ['bad', 'test FAILED', 'Error: denied', 'ok'].map((text, i) => ({ text, left: 80, y: 300 - i * 20, red: i === 0, cell: 10 }))
  const level = buildLevel(800, 480, rows, [{ x: 0, end: 800, y: 456 }], [{ x: 405, top: 64, bottom: 456 }])
  expect(level.ledges.filter(l => l.word).map(l => l.hot)).toEqual([true, true, true, true, true, false])
  expect(level.ledges[0]).toMatchObject({ y: 456, word: false })
  expect(level.pegs.some(p => p.x === 405)).toBe(true)
  expect(level.starts.every(s => s.y !== 300)).toBe(true)
})

it('adds reproducible ASCII shelves, beads, a mouse route and pegs to an empty screen', () => {
  const level = buildLevel(800, 480, [], [], [], 17)
  expect(level).toEqual(buildLevel(800, 480, [], [], [], 17))
  expect(level.ledges).not.toEqual(buildLevel(800, 480, [], [], [], 21).ledges)
  expect(level.ledges.every(l => l.label && l.x >= 0 && l.end <= 800)).toBe(true)
  expect(level.beads.length).toBeGreaterThan(0)
  expect(level.lines.length).toBeGreaterThan(0)
  expect(level.pegs.length).toBeGreaterThan(0)
})
