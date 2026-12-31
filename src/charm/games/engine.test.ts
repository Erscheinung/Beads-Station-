import { describe, expect, it, vi } from 'vitest'
import { Game, ROUND } from './engine'
import { buildLevel } from './level'

function tick(game: Game, n: number) {
  for (let i = 0; i < n; i++) game.step()
}

function course(hot = false) {
  return buildLevel(800, 400, [{ text: 'abcdefghijklmnopqrstuvwxyz', y: 313, left: 48, cell: 10, red: hot }])
}

describe('Cat Run', () => {
  it('clears a word, lands on its top once, then drops through and loses the streak at the floor', () => {
    const game = new Game('Cat Run', course())
    game.jump()
    tick(game, 23)
    expect(game.y).toBeLessThan(300)
    expect(game.words).toBe(0)
    tick(game, 25)
    expect(game.y).toBe(313)
    expect(game.words).toBe(1)
    expect(game.streak).toBe(1)
    expect(game.lit[game.ground]).toBeGreaterThan(game.ticks)
    game.drop()
    tick(game, 18)
    expect(game.y).toBe(game.level.floor)
    expect(game.streak).toBe(0)
    expect(game.lives).toBe(3)
  })

  it('gives a tap less lift and allows just one extra jump in flight', () => {
    const tap = new Game('Cat Run', course())
    const hold = new Game('Cat Run', course())
    tap.jump()
    hold.jump()
    tap.held = false
    tick(tap, 15)
    tick(hold, 15)
    expect(tap.y).toBeGreaterThan(hold.y)
    hold.jump()
    tick(hold, 3)
    const v = hold.vy
    hold.jump()
    expect(hold.vy).toBe(v)
    expect(hold.jumps).toBe(2)
  })

  it('grips a pane seam while jump is held and releases it', () => {
    const level = course()
    level.walls.push({ x: 80, top: 90, bottom: 396 })
    const game = new Game('Cat Run', level)
    game.jump()
    tick(game, 16)
    const x = game.x, y = game.y
    tick(game, 8)
    expect(game.x).toBe(x)
    expect(game.y).toBeLessThan(y)
    game.held = false
    game.step()
    expect(game.x).toBeGreaterThan(x)
  })

  it('loses one life per hot encounter, with time to get away', () => {
    const game = new Game('Cat Run', course(true))
    for (let lives = 2; lives >= 0; lives--) {
      game.x = 60
      game.y = 310
      game.vy = 4
      game.step()
      expect(game.lives).toBe(lives)
      tick(game, 111)
      expect(game.lives).toBe(lives)
    }
    expect(game.finished).toBe(true)
    const score = game.score
    tick(game, 30)
    expect(game.score).toBe(score)
  })

  it('wraps up the page, rewards a bead and stops at 75 seconds', () => {
    const level = course()
    const game = new Game('Cat Run', level)
    game.x = level.width - 1
    game.step()
    expect(game.x).toBe(0)
    expect(game.y).toBe(level.starts[0].y)
    game.x = level.beads[0].x
    game.y = level.beads[0].y + 14
    game.jump()
    game.step()
    expect(game.score).toBeGreaterThanOrEqual(15)
    game.x = level.width - 1
    game.step()
    expect(game.y).toBeLessThan(level.starts[0].y)
    tick(game, ROUND)
    expect(game.ticks).toBe(ROUND)
    expect(game.finished).toBe(true)
  })

  it('replays from a seed without building new collections in the tick', () => {
    const a = new Game('Cat Run', buildLevel(920, 500, [], [], [], 42))
    const b = new Game('Cat Run', buildLevel(920, 500, [], [], [], 42))
    const lit = a.lit, taken = a.taken
    const spies = [vi.spyOn(Array.prototype, 'map'), vi.spyOn(Array.prototype, 'filter'), vi.spyOn(Array.prototype, 'slice'), vi.spyOn(Array.prototype, 'flatMap')]
    let calls = 0
    try {
      for (let i = 0; i < 800; i++) {
        if (i % 72 === 0) { a.jump(); b.jump() }
        a.step()
        b.step()
      }
      for (const spy of spies) calls += spy.mock.calls.length
    } finally { for (const spy of spies) spy.mockRestore() }
    expect(calls).toBe(0)
    expect(a.lit).toBe(lit)
    expect(a.taken).toBe(taken)
    expect(a).toEqual(b)
  })
})

describe('Bead Catch', () => {
  it('waits for a drop, deflects off a word, and lets a nudge steer back', () => {
    const level = course()
    level.pegs = [{ x: 405, y: 110, ledge: level.ledges.findIndex(l => l.word) }]
    const game = new Game('Bead Catch', level)
    game.aim(400)
    tick(game, 10)
    expect(game.y).toBe(64)
    game.release(400)
    tick(game, 26)
    expect(game.words).toBe(1)
    expect(game.vx).toBeLessThan(0)
    game.release(780)
    expect(game.vx).toBeGreaterThan(0)
    tick(game, 200)
    expect(game.drops).toBe(1)
    expect(game.falling).toBe(false)
  })

  it('preserves the round and a falling bead through a new screen snapshot', () => {
    const game = new Game('Bead Catch', course())
    game.release(120)
    tick(game, 12)
    const resized = new Game('Bead Catch', buildLevel(1200, 600, []), game)
    expect(resized.falling).toBe(true)
    expect(resized.x).toBeCloseTo(180)
    expect(resized.y).toBeCloseTo(game.y * 1.5)
    expect(resized.ticks).toBe(game.ticks)
    expect(resized.vy).toBe(game.vy)
  })

  it('scores consecutive catches and ends after twelve drops or three misses', () => {
    const level = course()
    level.pegs = []
    const game = new Game('Bead Catch', level)
    const misses = new Game('Bead Catch', level)
    for (let i = 0; i < 12; i++) {
      game.release(game.basket)
      tick(game, 120)
      misses.release(10)
      tick(misses, 120)
    }
    expect(game.caught).toBe(12)
    expect(game.score).toBeGreaterThan(360)
    expect(game.finished).toBe(true)
    expect(misses.lives).toBe(0)
    expect(misses.drops).toBe(3)
  })
})
