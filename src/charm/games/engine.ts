import type { Level } from './level'

export type GameName = 'Cat Run' | 'Bead Catch'
export const HZ = 60
export const ROUND = 75 * HZ
export const BASKET = 60
const FLOOR = -1, AIR = -2

/** Coordinates are the cat's paws in Run, the bead centre in Catch.
 * Velocities are pixels per tick. Only construction and resizing allocate. */
export class Game {
  ticks = 0
  score = 0
  lives = 3
  words = 0
  streak = 0
  x = 22
  y = 0
  prevX = 0
  prevY = 0
  vy = 0
  vx = 0
  ground = FLOOR
  jumps = 0
  held = false
  immune = 0
  pass = 0
  climb = 0
  mouse = 0
  mouseX = 0
  mousePrev = 0
  basket = 0
  falling = false
  drops = 0
  caught = 0
  lastCatch = -100
  private lastPeg = -1
  private launch = -1
  runway = 0
  private grace = 0
  readonly lit: Int32Array
  readonly taken: Uint8Array

  constructor(readonly name: GameName, readonly level: Level, previous?: Game) {
    this.lit = new Int32Array(level.ledges.length)
    this.taken = new Uint8Array(level.beads.length)
    if (previous) {
      this.score = previous.score
      this.words = previous.words
      this.ticks = previous.ticks
      this.lives = previous.lives
      this.pass = previous.pass
      this.streak = previous.streak
      this.immune = previous.immune
      this.drops = previous.drops
      this.caught = previous.caught
    }
    this.y = level.floor
    if (name === 'Bead Catch') this.ready()
    else {
      this.mouseX = this.mousePrev = level.lines[0]?.end ?? 0
      const bar = level.ledges.find(l => !l.word && !l.label && l.x === 0 && l.end >= level.width && l.y > level.floor - 50)
      if (bar) this.y = bar.y
    }
    if (previous) {
      this.x = previous.x * level.width / Math.max(1, previous.level.width)
      this.y = Math.min(level.floor, previous.y * level.height / Math.max(1, previous.level.height))
      this.vx = previous.vx
      this.vy = previous.vy
      this.jumps = previous.jumps
      this.held = previous.held
      this.falling = previous.falling
      this.launch = previous.launch
      this.mouse = previous.mouse
      this.mousePrev = this.mouseX = level.lines[this.mouse]?.end ?? 0
      if (previous.runway) this.runway = level.starts[this.launch]?.x ?? 0
    }
    this.prevX = this.x
    this.prevY = this.y
  }

  get finished() {
    return this.lives <= 0 || (this.name === 'Cat Run' ? this.ticks >= ROUND : this.drops >= 12)
  }

  jump() {
    if (this.finished || this.jumps >= 2) return
    this.vy = -10
    this.held = true
    this.jumps++
    this.ground = AIR
    this.grace = this.climb = 0
    this.runway = 0
  }

  drop() {
    if (this.ground < 0 && !this.climb && !this.runway) return
    this.ground = AIR
    this.climb = this.grace = 0
    this.runway = 0
    this.held = false
    this.y += 2
    this.vy = 3
    this.jumps = 1
  }

  private visit(index: number) {
    if (index < 0) return
    const word = this.level.ledges[index].word
    if (!this.lit[index] && word) this.words++
    this.lit[index] = this.ticks + 22
  }

  private wrap() {
    const { starts, floor, lines } = this.level
    this.pass++
    this.launch = starts.length ? (this.launch + 1) % starts.length : -1
    const start = starts[this.launch]
    this.prevX = this.x = 0
    this.prevY = this.y = start?.y ?? floor
    this.runway = start?.x ?? 0
    this.vy = this.jumps = this.climb = 0
    this.ground = FLOOR
    this.mouse = lines.length ? this.pass % lines.length : -1
    this.mouseX = this.mousePrev = lines[this.mouse]?.end ?? 0
    this.taken.fill(0)
  }

  private run() {
    const { level } = this
    if (this.ticks % 30 === 0) this.score++
    if (this.immune) this.immune--
    const line = level.lines[this.mouse]
    if (line) {
      this.mousePrev = this.mouseX
      this.mouseX -= 1.6
      if (this.mouseX < line.x) this.mouseX = this.mousePrev = line.end
    }

    if (this.climb && !this.held) this.climb = 0
    if (this.climb) {
      this.y = Math.max(this.climb, this.y - 4)
      if (this.y <= this.climb) { this.climb = 0; this.vy = -4 }
    } else {
      this.x += Math.min(7, 3.4 + this.pass * 0.24)
      if (this.x >= level.width) { this.wrap(); return }
      // Holding jump at a vertical edge grips the seam. Let go to run on.
      if (this.held && this.ground === AIR) {
        for (let i = 0; i < level.walls.length; i++) {
          const wall = level.walls[i]
          if (this.prevX + 16 < wall.x && this.x + 16 >= wall.x && this.y > wall.top + 10 && this.y <= wall.bottom) {
            this.climb = Math.max(32, wall.top)
            this.vy = this.jumps = 0
            break
          }
        }
      }
    }
    if (this.x + 8 >= this.runway) this.runway = 0
    if (!this.climb && !this.runway) {
      this.vy = Math.min(14, this.vy + (this.held && this.vy < 0 ? 0.38 : 0.78))
      this.y = Math.max(32, this.y + this.vy)
      if (this.y === 32) this.vy = Math.max(0, this.vy)
      let hit = AIR
      if (this.vy >= 0) {
        // Descending order means the last crossed platform is the highest.
        for (let i = 0; i < level.ledges.length; i++) {
          const l = level.ledges[i]
          if (l.y < this.prevY) break
          if (l.y <= this.y && this.x + 8 >= l.x && this.x - 8 <= l.end) {
            this.y = l.y
            hit = i
          }
        }
        if (this.y >= level.floor) { this.y = level.floor; hit = FLOOR; this.streak = 0 }
      }
      if (hit !== AIR) {
        this.vy = this.jumps = 0
        this.grace = 5
        if (hit >= 0 && hit !== this.ground) {
          this.visit(hit)
          if (!level.ledges[hit].hot) this.score += Math.min(8, ++this.streak)
        }
      } else if (this.grace && --this.grace === 0) this.jumps = 1
      this.ground = hit
    }
    if (!this.immune && !this.runway) {
      for (let i = 0; i < level.ledges.length; i++) {
        const l = level.ledges[i]
        if (l.hot && this.x + 9 >= l.x && this.x - 9 <= l.end && this.y >= l.y && this.y - 20 <= l.y) {
          this.lives--
          this.immune = 110
          this.streak = 0
          this.vy = -7
          this.ground = AIR
          this.climb = 0
          break
        }
      }
    }
    for (let i = 0; i < level.beads.length; i++) {
      const b = level.beads[i]
      if (!this.taken[i] && Math.abs(this.x - b.x) < 20 && Math.abs(this.y - 14 - b.y) < 19) {
        this.taken[i] = 1
        this.score += 15
      }
    }
    if (line && Math.abs(this.mouseX - this.x) < 22 && Math.abs(line.y - this.y) < 24) {
      this.mouse = -1
      this.score += 40
    }
  }

  private ready() {
    this.falling = false
    this.lastPeg = -1
    this.vx = this.vy = 0
    this.prevY = this.y = 64
    this.basket = this.level.width * (0.25 + ((this.drops * 7 + 4) % 9) / 16)
    this.prevX = this.x = this.level.width / 2
  }

  aim(x: number) {
    if (!this.falling) this.prevX = this.x = Math.max(10, Math.min(this.level.width - 10, x))
  }

  release(x: number) {
    if (this.finished) return
    if (!this.falling) {
      this.aim(x)
      this.falling = true
    } else {
      this.vx = Math.max(-6, Math.min(6, this.vx + (x < this.x ? -3 : 3)))
    }
  }

  private catchBead() {
    if (!this.falling) return
    this.vy = Math.min(5, this.vy + 0.105)
    this.x += this.vx
    this.y += this.vy
    if (this.x <= 9 || this.x >= this.level.width - 9) {
      this.x = Math.max(9, Math.min(this.level.width - 9, this.x))
      this.vx *= -0.85
    }
    if (this.vy > 0) {
      for (let i = 0; i < this.level.pegs.length; i++) {
        const p = this.level.pegs[i]
        const dx = this.x - p.x, dy = this.y - p.y
        if (i === this.lastPeg || dy > 0 || dx * dx + dy * dy > 225) continue
        this.lastPeg = i
        this.visit(p.ledge)
        this.score += 2
        this.vx = Math.max(-5, Math.min(5, this.vx * 0.55 + (dx < 0 ? -1.7 : 1.7) + dx * 0.12))
        this.vy = -Math.min(1.8, this.vy * 0.4)
        break
      }
    }
    if (this.y < this.level.floor - 25) return
    if (Math.abs(this.x - this.basket) <= BASKET) {
      this.score += 30 + 5 * this.streak++
      this.caught++
      this.lastCatch = this.ticks
    } else { this.lives--; this.streak = 0 }
    this.drops++
    this.ready()
  }

  step() {
    if (this.finished) return
    this.ticks++
    this.prevX = this.x
    this.prevY = this.y
    if (this.name === 'Cat Run') this.run()
    else this.catchBead()
  }
}
