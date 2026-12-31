import { describe, expect, it } from 'vitest'
import { SCENE_IDS } from '../state/charmPreferences'
import { chooseScene, createScene, frameHtml, MAX_COLS, MAX_ROWS, MIN_COLS, MIN_ROWS, TONES } from './scenes'

function frames(id: (typeof SCENE_IDS)[number], seed: number, count: number, cols = 60, rows = 20): string[] {
  const scene = createScene(id, cols, rows, seed)
  const out: string[] = []
  for (let i = 0; i < count; i++) { scene.step(); out.push(scene.render()) }
  return out
}

describe('idle scenes', () => {
  for (const id of SCENE_IDS) {
    describe(id, () => {
      it('is deterministic for a seed and differs between seeds', () => {
        expect(frames(id, 5, 120)).toEqual(frames(id, 5, 120))
        expect(frames(id, 5, 120)).not.toEqual(frames(id, 6, 120))
      })
      it('keeps every frame exactly rows by cols, printable ASCII', () => {
        for (const frame of frames(id, 3, 400, 50, 16)) {
          const lines = frame.split('\n')
          expect(lines).toHaveLength(16)
          for (const line of lines) { expect(line).toHaveLength(50); expect(line).toMatch(/^[\x20-\x7e]*$/) }
        }
      })
      it('gives a tone letter for every cell, from the known set, in the same shape', () => {
        const scene = createScene(id, 50, 16, 8)
        for (let i = 0; i < 200; i++) {
          scene.step()
          const text = scene.render().split('\n'), tones = scene.tones().split('\n')
          expect(tones).toHaveLength(text.length)
          tones.forEach(line => { expect(line).toHaveLength(50); expect(line).toMatch(new RegExp(`^[ ${TONES}]*$`)) })
        }
      })
      it('stays small and quick at the largest size', () => {
        const scene = createScene(id, MAX_COLS, MAX_ROWS, 2)
        const started = performance.now()
        for (let i = 0; i < 60; i++) { scene.step(); scene.render(); scene.tones() }
        expect((performance.now() - started) / 60).toBeLessThan(20)
        expect(scene.render().length).toBeLessThanOrEqual(MAX_COLS * MAX_ROWS + MAX_ROWS)
      })
      it('uses multiple tones on visible glyphs', () => {
        const scene = createScene(id, 60, 20, 8)
        const used = new Set<string>()
        for (let i = 0; i < 120; i++) {
          scene.step()
          const frame = scene.render(), tones = scene.tones()
          for (let j = 0; j < frame.length; j++) if (frame[j] !== ' ' && TONES.includes(tones[j])) used.add(tones[j])
        }
        expect(used.size).toBeGreaterThan(1)
      })
      it('actually animates', () => {
        const all = frames(id, 9, 300)
        expect(new Set(all).size).toBeGreaterThan(5)
      })
      it('clamps absurd sizes', () => {
        const big = createScene(id, 10_000, 10_000, 1)
        expect(big.cols).toBe(MAX_COLS)
        expect(big.rows).toBe(MAX_ROWS)
        const small = createScene(id, 1, NaN, 1)
        expect(small.cols).toBe(MIN_COLS)
        expect(small.rows).toBe(MIN_ROWS)
        expect(small.render().split('\n')).toHaveLength(MIN_ROWS)
      })
    })
  }

  it('rain eventually flashes lightning', () => {
    const scene = createScene('rain', 60, 20, 4)
    let flashed = false
    for (let i = 0; i < 1500 && !flashed; i++) { scene.step(); flashed = scene.flash }
    expect(flashed).toBe(true)
  })

  it('bonsai grows: later frames hold more branch than the first', () => {
    const list = frames('bonsai', 2, 200, 60, 24)
    const count = (frame: string) => (frame.match(/[|/\\&]/g) ?? []).length
    expect(count(list[199])).toBeGreaterThan(count(list[0]))
  })

  it('registers every idle picture', () => {
    expect(SCENE_IDS.length).toBeGreaterThanOrEqual(16)
    for (const id of ['warp', 'beadrain', 'life', 'city', 'lighthouse', 'fireflies', 'orbits', 'crossing', 'jellyfish', 'rooftop', 'mycelium', 'terminal'] as const) expect(SCENE_IDS).toContain(id)
  })

  it('warp spreads outward: late frames have stars far from the centre', () => {
    const list = frames('warp', 4, 200, 60, 20)
    const outer = (frame: string) => frame.split('\n').slice(0, 3).join('').replace(/ /g, '').length
    expect(outer(list[199])).toBeGreaterThan(0)
  })

  it('life keeps living: cells are always on the board, and it reseeds rather than dying', () => {
    for (const frame of frames('life', 3, 900, 40, 14).filter((_, i) => i % 30 === 0)) expect(frame.replace(/[\s\n]/g, '').length).toBeGreaterThan(0)
  })

  it('city windows change over time', () => {
    const list = frames('city', 2, 300, 60, 20)
    const lit = (frame: string) => (frame.match(/#/g) ?? []).length
    expect(new Set(list.map(lit)).size).toBeGreaterThan(2)
  })

  it('lighthouse beam sweeps in and out of view', () => {
    const list = frames('lighthouse', 6, 300, 70, 22)
    const beam = (frame: string) => (frame.match(/=/g) ?? []).length
    expect(Math.max(...list.map(beam))).toBeGreaterThan(Math.min(...list.map(beam)))
  })

  it('bonsai moves through seasons: a later cycle changes the leaf tone', () => {
    const scene = createScene('bonsai', 60, 24, 5)
    const tonesSeen = new Set<string>()
    for (let i = 0; i < 12 * 40 * 3 + 800; i++) { scene.step(); if (i % 40 === 0) { scene.render(); for (const ch of scene.tones()) if (ch !== ' ' && ch !== '\n') tonesSeen.add(ch) } }
    expect(tonesSeen.has('g')).toBe(true)
    expect(tonesSeen.size).toBeGreaterThan(1)
  })

  it('renders toned frames as escaped HTML with few spans', () => {
    expect(frameHtml('a<b>&c', '  w   ')).toBe('a&lt;<span class="bs-idle__t-w">b</span>&gt;&amp;c')
    const scene = createScene('city', 60, 20, 1)
    scene.step()
    const html = frameHtml(scene.render(), scene.tones())
    expect(html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).toBe(scene.render())
    expect((html.match(/<span/g) ?? []).length).toBeLessThan(900)
  })

  it('rotation cycles through all scenes; a pick stays put', () => {
    expect(new Set(SCENE_IDS.map((_, n) => chooseScene('rotate', n)))).toEqual(new Set(SCENE_IDS))
    expect(chooseScene('rain', 7)).toBe('rain')
  })
})
