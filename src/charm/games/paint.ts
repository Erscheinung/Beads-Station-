import { CAT_FRAMES, type CatFrameName } from '../catSprites'
import type { CatCoat } from '../../state/charmPreferences'
import { BASKET, type Game } from './engine'
import type { Level } from './level'

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d')!
}

// Resolve the same CSS coat as the walking cat, including relative colours.
function sprites(host: HTMLElement, coat: CatCoat) {
  const probe = document.createElement('span')
  probe.className = 'bs-cat'
  probe.dataset.coat = coat
  host.append(probe)
  const inks: Record<string, string> = {}
  for (const [key, part] of Object.entries({ f: 'fur', m: 'muzzle', d: 'shade', o: 'outline', n: 'nose', e: 'eye' })) {
    probe.style.color = `var(--${part})`
    inks[key] = getComputedStyle(probe).color
  }
  probe.remove()
  const frames: CatFrameName[] = ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'pounce2', 'climb1', 'climb2', 'lookup1', 'happy', 'startle']
  return frames.map(frame => {
    const ctx = surface(48, 32)
    CAT_FRAMES[frame].forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '.') continue
        ctx.fillStyle = inks[row[x]]
        ctx.fillRect(x * 2, y * 2, 2, 2)
      }
    })
    return ctx.canvas
  })
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, ink: string) {
  ctx.fillStyle = ink
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
}

export function painter(canvas: HTMLCanvasElement, coat: CatCoat) {
  const ctx = canvas.getContext('2d')!
  const cats = sprites(canvas.parentElement!, coat)
  const style = getComputedStyle(canvas)
  const color = (name: string) => style.getPropertyValue('--bs-' + name).trim()
  const fg = color('fg'), muted = color('fg-muted'), bg = color('bg')
  const orange = color('orange'), red = color('red'), cyan = color('cyan'), accent = color('accent')
  const bead = surface(20, 20)
  circle(bead, 10, 10, 10, bg)
  circle(bead, 10, 10, 9, orange)
  circle(bead, 10, 10, 4, bg)
  circle(bead, 6, 5, 1.5, color('on-orange'))
  const mouse = surface(28, 14)
  mouse.fillStyle = muted
  mouse.fillRect(13, 5, 14, 7)
  mouse.fillRect(10, 7, 6, 4)
  mouse.fillRect(22, 3, 4, 4)
  mouse.fillRect(1, 9, 12, 2)
  mouse.fillRect(0, 6, 3, 4)
  mouse.fillStyle = fg
  mouse.fillRect(20, 7, 2, 2)
  circle(mouse, 16, 4, 4, red)
  let backdrop: HTMLCanvasElement

  function prepare(level: Level, run: boolean) {
    canvas.width = level.width
    canvas.height = level.height
    ctx.imageSmoothingEnabled = false
    const base = surface(level.width, level.height)
    backdrop = base.canvas
    base.font = '15px ui-monospace, monospace'
    base.textBaseline = 'top'
    for (const l of level.ledges) {
      if (l.label) {
        base.fillStyle = muted
        base.fillText(l.label, l.x, l.y + 2, l.end - l.x)
      }
      base.globalAlpha = l.hot && run ? 1 : l.word ? 0.46 : 0.78
      base.fillStyle = l.hot && run ? red : l.word ? muted : cyan
      base.fillRect(l.x, Math.round(l.y), l.end - l.x, l.hot && run ? 3 : 1)
      base.globalAlpha = 1
    }
    for (const wall of level.walls) {
      base.fillStyle = cyan
      base.fillRect(wall.x, wall.top, 1, wall.bottom - wall.top)
      if (run) for (let y = wall.top; y < wall.bottom; y += 18) base.fillRect(wall.x - 3, y, 6, 2)
    }
    if (!run) for (const p of level.pegs) {
      circle(base, p.x, p.y, 6, bg)
      circle(base, p.x, p.y, 4, p.ledge < 0 ? cyan : accent)
    }
  }

  function draw(game: Game, alpha: number) {
    const { level, ticks } = game
    const x = Math.round(game.prevX + (game.x - game.prevX) * alpha)
    const y = Math.round(game.prevY + (game.y - game.prevY) * alpha)
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(backdrop, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = orange
    for (let i = 0; i < game.lit.length; i++) {
      if (game.lit[i] <= ticks) continue
      const l = level.ledges[i]
      ctx.fillRect(l.x, l.y, l.end - l.x, 3)
    }
    if (game.name === 'Cat Run') {
      if (game.runway) {
        ctx.fillStyle = cyan
        for (let i = 0; i < game.runway; i += 10) ctx.fillRect(i, y, 6, 2)
      }
      for (let i = 0; i < level.beads.length; i++) {
        const b = level.beads[i]
        if (!game.taken[i]) ctx.drawImage(bead.canvas, b.x - 8, b.y - 8, 16, 16)
      }
      const line = level.lines[game.mouse]
      if (line) ctx.drawImage(mouse.canvas, game.mousePrev + (game.mouseX - game.mousePrev) * alpha - 14, line.y - 14)
      const stride = Math.floor(ticks / 6)
      const frame = game.immune > 90 ? 11 : game.climb ? 7 + stride % 2 : game.ground < -1 ? 6 : stride % 6
      if (game.immune) {
        ctx.strokeStyle = red
        ctx.beginPath()
        ctx.arc(x, y - 15, 26, 0, 2 * Math.PI)
        ctx.stroke()
      }
      ctx.drawImage(cats[frame], x - 24, y - 32)
    } else {
      const bottom = level.floor
      ctx.fillStyle = cyan
      ctx.fillRect(game.basket - BASKET, bottom - 5, BASKET * 2, 4)
      ctx.fillRect(game.basket - BASKET, bottom - 21, 4, 16)
      ctx.fillRect(game.basket + BASKET - 4, bottom - 21, 4, 16)
      ctx.drawImage(cats[ticks - game.lastCatch < 38 ? 10 : 9], game.basket - 24, bottom - 37)
      if (!game.falling) {
        ctx.fillStyle = muted
        for (let i = 14; i < 60; i += 8) ctx.fillRect(x, y + i, 1, 4)
      }
      ctx.drawImage(bead.canvas, x - 10, y - 10)
    }
  }
  return { prepare, draw }
}
