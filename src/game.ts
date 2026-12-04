import { drawText, drawTextCentered } from './engine/font'
import { GameLoop } from './engine/loop'
import { Input } from './engine/input'
import { Screen, VIEW_H, VIEW_W } from './engine/screen'

/** Shared palette — a small, moody dungeon ramp. */
export const PALETTE = {
  void: '#0d0b14',
  stoneDark: '#1c1826',
  stone: '#262033',
  stoneLight: '#332b45',
  ember: '#f2a65a',
  flame: '#ffd27a',
  bone: '#e8e1cf',
  dim: '#7a6f8f',
  blood: '#c8445a',
}

const TILE = 16
const HERO_SPEED = 72 // px per second

// 8×8 placeholder hero: a hooded wanderer. '.' transparent, letters index COLORS.
const HERO_SPRITE = [
  '..hhhh..',
  '.hhhhhh.',
  '.hsffsh.',
  '.hffffh.',
  '..cccc..',
  '.cccccc.',
  '.c.cc.c.',
  '..b..b..',
]
const HERO_COLORS: Record<string, string> = {
  h: '#5b4a7a',
  s: '#0d0b14',
  f: '#e8c39e',
  c: '#8a3b52',
  b: '#3a2f22',
}

interface Vec {
  x: number
  y: number
}

export class Game {
  private readonly screen: Screen
  private readonly input = new Input()
  private readonly loop: GameLoop

  // Previous and current simulation state, interpolated on render.
  private prev: Vec = { x: VIEW_W / 2 - 4, y: VIEW_H / 2 - 4 }
  private hero: Vec = { ...this.prev }
  private time = 0
  private flicker = 1
  private showDebug = false

  constructor(parent: HTMLElement) {
    this.screen = new Screen(parent)
    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha) => this.render(alpha),
    })

    // Auto-pause when the tab or window loses focus.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.loop.paused = true
    })
    window.addEventListener('blur', () => (this.loop.paused = true))
  }

  start() {
    this.loop.start()
  }

  private update(dt: number) {
    const { input } = this
    if (input.pressed('debug')) this.showDebug = !this.showDebug
    if (input.pressed('pause')) this.loop.paused = true

    this.time += dt
    this.prev = { ...this.hero }

    let dx = 0
    let dy = 0
    if (input.down('left')) dx -= 1
    if (input.down('right')) dx += 1
    if (input.down('up')) dy -= 1
    if (input.down('down')) dy += 1
    if (dx && dy) {
      dx *= Math.SQRT1_2
      dy *= Math.SQRT1_2
    }
    this.hero.x = clamp(this.hero.x + dx * HERO_SPEED * dt, TILE, VIEW_W - TILE - 8)
    this.hero.y = clamp(this.hero.y + dy * HERO_SPEED * dt, TILE * 2, VIEW_H - TILE - 8)

    // Torchlight: layered sines read as an organic flicker.
    this.flicker = 1 + 0.04 * Math.sin(this.time * 9) + 0.03 * Math.sin(this.time * 23.7)

    input.endFrame()
  }

  private render(alpha: number) {
    const { ctx } = this.screen
    const x = Math.round(lerp(this.prev.x, this.hero.x, alpha))
    const y = Math.round(lerp(this.prev.y, this.hero.y, alpha))

    this.drawFloor(ctx)
    this.drawSprite(ctx, HERO_SPRITE, HERO_COLORS, x, y + (this.isMoving() ? bob(this.time) : 0))
    this.drawTorchlight(ctx, x + 4, y + 4)

    drawTextCentered(ctx, 'TINY DUNGEON', VIEW_W / 2, 8, PALETTE.flame, 2)
    drawTextCentered(ctx, 'ARROWS / WASD TO MOVE  -  F3 DEBUG  -  P PAUSE', VIEW_W / 2, VIEW_H - 9, PALETTE.dim)

    if (this.showDebug) this.drawDebug(ctx, x, y)
    if (this.loop.paused) this.drawPaused(ctx)
  }

  private isMoving() {
    return this.prev.x !== this.hero.x || this.prev.y !== this.hero.y
  }

  private drawFloor(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = PALETTE.void
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    for (let ty = 1; ty < VIEW_H / TILE - 0.5; ty++) {
      for (let tx = 0; tx < VIEW_W / TILE; tx++) {
        const wall = ty === 1 || tx === 0 || tx === VIEW_W / TILE - 1 || ty >= Math.floor(VIEW_H / TILE) - 1
        const px = tx * TILE
        const py = ty * TILE
        if (wall) {
          ctx.fillStyle = PALETTE.stoneLight
          ctx.fillRect(px, py, TILE, TILE)
          ctx.fillStyle = PALETTE.stone
          ctx.fillRect(px, py + TILE - 3, TILE, 3)
          ctx.fillRect(px + ((tx + ty) % 2 ? 4 : 10), py, 1, TILE - 3)
        } else {
          ctx.fillStyle = (tx + ty) % 2 ? PALETTE.stone : PALETTE.stoneDark
          ctx.fillRect(px, py, TILE, TILE)
          // A few deterministic pebbles so the floor isn't a flat checkerboard.
          if (hash(tx, ty) % 5 === 0) {
            ctx.fillStyle = PALETTE.stoneLight
            ctx.fillRect(px + (hash(ty, tx) % 12) + 2, py + (hash(tx * 3, ty) % 12) + 2, 2, 1)
          }
        }
      }
    }
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    sprite: string[],
    colors: Record<string, string>,
    x: number,
    y: number,
  ) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillRect(x + 1, y + sprite.length, sprite[0].length - 2, 1)
    sprite.forEach((row, sy) => {
      for (let sx = 0; sx < row.length; sx++) {
        const color = colors[row[sx]]
        if (!color) continue
        ctx.fillStyle = color
        ctx.fillRect(x + sx, y + sy, 1, 1)
      }
    })
  }

  private drawTorchlight(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const r = 70 * this.flicker
    const warm = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    warm.addColorStop(0, 'rgba(255, 196, 120, 0.18)')
    warm.addColorStop(1, 'rgba(255, 196, 120, 0)')
    ctx.fillStyle = warm
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)

    const dark = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, r * 1.6)
    dark.addColorStop(0, 'rgba(13, 11, 20, 0)')
    dark.addColorStop(1, 'rgba(13, 11, 20, 0.85)')
    ctx.fillStyle = dark
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  }

  private drawDebug(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const { fps, ups } = this.loop.stats
    const lines = [`FPS ${fps}`, `UPS ${ups}`, `POS ${x},${y}`, `SCALE ${this.screen.scale}X`]
    ctx.fillStyle = 'rgba(13, 11, 20, 0.8)'
    ctx.fillRect(2, 2, 46, lines.length * 7 + 3)
    lines.forEach((line, i) => drawText(ctx, line, 4, 4 + i * 7, PALETTE.bone))
  }

  private drawPaused(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = 'rgba(13, 11, 20, 0.7)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    drawTextCentered(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 12, PALETTE.ember, 3)
    drawTextCentered(ctx, 'CLICK OR PRESS ANY KEY', VIEW_W / 2, VIEW_H / 2 + 10, PALETTE.dim)
    this.armResume()
  }

  private resumeArmed = false
  private armResume() {
    if (this.resumeArmed) return
    this.resumeArmed = true
    const resume = () => {
      this.loop.paused = false
      this.resumeArmed = false
      window.removeEventListener('keydown', resume)
      window.removeEventListener('pointerdown', resume)
    }
    // Defer so the key that paused the game doesn't immediately resume it.
    setTimeout(() => {
      window.addEventListener('keydown', resume)
      window.addEventListener('pointerdown', resume)
    }, 150)
  }
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

/** One-pixel walk bob, two steps per cycle. */
function bob(t: number) {
  return Math.sin(t * 14) > 0 ? -1 : 0
}

/** Cheap deterministic integer hash for decoration placement. */
function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return Math.abs(h ^ (h >>> 16))
}
