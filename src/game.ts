import { drawText, drawTextCentered } from './engine/font'
import { GameLoop } from './engine/loop'
import { Input } from './engine/input'
import { clamp, lerp } from './engine/math'
import { Screen, VIEW_H, VIEW_W } from './engine/screen'
import { Lighting } from './gfx/lighting'
import { TileRenderer } from './gfx/renderer'
import { TILE, Tileset } from './gfx/tileset'
import { PALETTE } from './palette'
import { type Dungeon, generateDungeon, randomSeed } from './world/bsp'
import { T } from './world/tilemap'

const HERO_SPEED = 72 // px per second
const CAMERA_LAG = 8 // higher = snappier follow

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
  private readonly tileset = new Tileset()
  private readonly tiles = new TileRenderer(this.tileset)
  private readonly lighting = new Lighting()
  private dungeon: Dungeon = generateDungeon(seedFromUrl() ?? randomSeed())

  // Previous and current simulation state, interpolated on render.
  private prev: Vec = { x: 0, y: 0 }
  private hero: Vec = { x: 0, y: 0 }
  private prevCam: Vec = { x: 0, y: 0 }
  private cam: Vec = { x: 0, y: 0 }
  private time = 0
  private flicker = 1
  private showDebug = false
  private showTileset = false
  private showMap = false

  constructor(parent: HTMLElement) {
    this.screen = new Screen(parent)
    this.enterDungeon(this.dungeon)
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

  private get map() {
    return this.dungeon.map
  }

  /** Bake a freshly generated floor, drop the hero in and snap the camera. */
  private enterDungeon(dungeon: Dungeon) {
    this.dungeon = dungeon
    this.tiles.setMap(dungeon.map)
    this.hero = { x: dungeon.start.x * TILE + 4, y: dungeon.start.y * TILE + 4 }
    this.prev = { ...this.hero }
    this.cam = this.cameraTarget()
    this.prevCam = { ...this.cam }
    // Shareable: the URL hash always holds the current seed.
    history.replaceState(null, '', `#${seedLabel(dungeon.seed)}`)
  }

  private update(dt: number) {
    const { input } = this
    if (input.pressed('debug')) this.showDebug = !this.showDebug
    if (input.pressed('tiles')) this.showTileset = !this.showTileset
    if (input.pressed('map')) this.showMap = !this.showMap
    if (input.pressed('regen')) this.enterDungeon(generateDungeon(randomSeed()))
    if (input.pressed('pause')) this.loop.paused = true

    this.time += dt
    this.prev = { ...this.hero }
    this.prevCam = { ...this.cam }

    let dx = 0
    let dy = 0
    if (!this.showTileset && !this.showMap) {
      if (input.down('left')) dx -= 1
      if (input.down('right')) dx += 1
      if (input.down('up')) dy -= 1
      if (input.down('down')) dy += 1
    }
    if (dx && dy) {
      dx *= Math.SQRT1_2
      dy *= Math.SQRT1_2
    }
    // Axis-separated so the hero slides along walls instead of sticking.
    const nx = this.hero.x + dx * HERO_SPEED * dt
    if (this.canStand(nx, this.hero.y)) this.hero.x = nx
    const ny = this.hero.y + dy * HERO_SPEED * dt
    if (this.canStand(this.hero.x, ny)) this.hero.y = ny

    const target = this.cameraTarget()
    const k = Math.min(1, dt * CAMERA_LAG)
    this.cam.x += (target.x - this.cam.x) * k
    this.cam.y += (target.y - this.cam.y) * k

    // Torchlight: layered sines read as an organic flicker.
    this.flicker = 1 + 0.04 * Math.sin(this.time * 9) + 0.03 * Math.sin(this.time * 23.7)

    input.endFrame()
  }

  /**
   * Free-roam placeholder collision: the hero's feet must rest on walkable
   * tiles. Gets replaced by grid-based turns once the turn system lands.
   */
  private canStand(x: number, y: number) {
    const feet = [
      [x + 1, y + 5],
      [x + 6, y + 5],
      [x + 1, y + 7],
      [x + 6, y + 7],
    ]
    return feet.every(([fx, fy]) => this.map.isOpen(Math.floor(fx / TILE), Math.floor(fy / TILE)))
  }

  /** Center on the hero, clamped so the view never leaves the map. */
  private cameraTarget(): Vec {
    const maxX = Math.max(0, this.map.w * TILE - VIEW_W)
    const maxY = Math.max(0, this.map.h * TILE - VIEW_H)
    return {
      x: clamp(this.hero.x + 4 - VIEW_W / 2, 0, maxX),
      y: clamp(this.hero.y + 4 - VIEW_H / 2, 0, maxY),
    }
  }

  private render(alpha: number) {
    const { ctx } = this.screen
    const camX = Math.round(lerp(this.prevCam.x, this.cam.x, alpha))
    const camY = Math.round(lerp(this.prevCam.y, this.cam.y, alpha))
    const x = Math.round(lerp(this.prev.x, this.hero.x, alpha)) - camX
    const y = Math.round(lerp(this.prev.y, this.hero.y, alpha)) - camY

    ctx.fillStyle = PALETTE.void
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    this.tiles.draw(ctx, camX, camY, this.time)
    this.drawSprite(ctx, HERO_SPRITE, HERO_COLORS, x, y + (this.isMoving() ? bob(this.time) : 0))

    this.lighting.add(x + 4, y + 4, 96 * this.flicker, 1)
    for (const t of this.tiles.visibleTorches(camX, camY)) {
      const f = 1 + 0.06 * Math.sin(this.time * 11 + t.seed) + 0.04 * Math.sin(this.time * 27 + t.seed * 3)
      this.lighting.add(t.x, t.y, 60 * f, 0.9)
    }
    this.lighting.apply(ctx)

    drawTextCentered(ctx, 'TINY DUNGEON', VIEW_W / 2, 6, PALETTE.flame, 2)
    drawTextCentered(ctx, 'WASD MOVE  -  M MAP  -  N NEW DUNGEON  -  T TILES  -  P PAUSE', VIEW_W / 2, VIEW_H - 9, PALETTE.dim)

    if (this.showMap) this.drawMinimap(ctx, x + camX, y + camY)
    if (this.showTileset) this.drawTileset(ctx)
    if (this.showDebug) this.drawDebug(ctx, x + camX, y + camY, camX, camY)
    if (this.loop.paused) this.drawPaused(ctx)
  }

  private isMoving() {
    return this.prev.x !== this.hero.x || this.prev.y !== this.hero.y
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

  /**
   * Whole-floor overview at 2px per tile, with the BSP leaves outlined so the
   * partition that shaped the dungeon is visible.
   */
  private drawMinimap(ctx: CanvasRenderingContext2D, heroX: number, heroY: number) {
    const { map, leaves, rooms, seed } = this.dungeon
    const s = 2
    const w = map.w * s
    const h = map.h * s
    const ox = Math.round((VIEW_W - w) / 2)
    const oy = Math.round((VIEW_H - h) / 2) + 3

    ctx.fillStyle = 'rgba(13, 11, 20, 0.92)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    drawTextCentered(ctx, `SEED ${seedLabel(seed)}  -  ${rooms.length} ROOMS`, VIEW_W / 2, oy - 10, PALETTE.ember)

    ctx.fillStyle = PALETTE.stoneDark
    for (const leaf of leaves) {
      ctx.fillRect(ox + leaf.x * s, oy + leaf.y * s, leaf.w * s, 1)
      ctx.fillRect(ox + leaf.x * s, oy + leaf.y * s, 1, leaf.h * s)
    }
    ctx.fillRect(ox + w, oy, 1, h)
    ctx.fillRect(ox, oy + h, w + 1, 1)

    const colors: Partial<Record<number, string>> = {
      [T.Floor]: PALETTE.iron,
      [T.Wall]: PALETTE.stoneEdge,
      [T.Door]: PALETTE.woodLight,
      [T.Stairs]: PALETTE.flame,
    }
    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const color = colors[map.get(tx, ty)]
        if (!color) continue
        ctx.fillStyle = color
        ctx.fillRect(ox + tx * s, oy + ty * s, s, s)
      }
    }

    // Stairs pulse, hero blinks.
    const { stairs } = this.dungeon
    if (Math.sin(this.time * 6) > 0) {
      ctx.fillStyle = PALETTE.flame
      ctx.fillRect(ox + stairs.x * s - 1, oy + stairs.y * s - 1, s + 2, s + 2)
    }
    if (Math.sin(this.time * 10) > -0.3) {
      ctx.fillStyle = PALETTE.blood
      const hx = Math.floor((heroX + 4) / TILE)
      const hy = Math.floor((heroY + 4) / TILE)
      ctx.fillRect(ox + hx * s - 1, oy + hy * s - 1, s + 2, s + 2)
    }
    drawTextCentered(ctx, 'M TO CLOSE  -  N NEW DUNGEON', VIEW_W / 2, oy + h + 5, PALETTE.dim)
  }

  /** Atlas viewer: every baked tile laid out on a checkerboard. */
  private drawTileset(ctx: CanvasRenderingContext2D) {
    const { names } = this.tileset
    const cols = 12
    const cell = TILE + 4
    const w = cols * cell
    const h = Math.ceil(names.length / cols) * cell
    const ox = Math.round((VIEW_W - w) / 2)
    const oy = Math.round((VIEW_H - h) / 2) + 4

    ctx.fillStyle = 'rgba(13, 11, 20, 0.9)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    drawTextCentered(ctx, `TILESET - ${names.length} TILES`, VIEW_W / 2, oy - 14, PALETTE.ember)
    names.forEach((name, i) => {
      const x = ox + (i % cols) * cell + 2
      const y = oy + Math.floor(i / cols) * cell + 2
      for (let cy = 0; cy < TILE; cy += 4) {
        for (let cx = 0; cx < TILE; cx += 4) {
          ctx.fillStyle = (cx + cy) % 8 ? PALETTE.stoneDark : PALETTE.stone
          ctx.fillRect(x + cx, y + cy, 4, 4)
        }
      }
      this.tileset.draw(ctx, name, x, y)
    })
    drawTextCentered(ctx, 'T TO CLOSE', VIEW_W / 2, oy + h + 4, PALETTE.dim)
  }

  private drawDebug(ctx: CanvasRenderingContext2D, x: number, y: number, camX: number, camY: number) {
    const { fps, ups } = this.loop.stats
    const tx = Math.floor((x + 4) / TILE)
    const ty = Math.floor((y + 4) / TILE)
    const lines = [
      `FPS ${fps}`,
      `UPS ${ups}`,
      `POS ${x},${y}`,
      `TILE ${tx},${ty}`,
      `CAM ${camX},${camY}`,
      `SEED ${seedLabel(this.dungeon.seed)}`,
      `SCALE ${this.screen.scale}X`,
    ]
    ctx.fillStyle = 'rgba(13, 11, 20, 0.8)'
    ctx.fillRect(2, 2, 54, lines.length * 7 + 3)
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

/** One-pixel walk bob, two steps per cycle. */
function bob(t: number) {
  return Math.sin(t * 14) > 0 ? -1 : 0
}

/** Seeds are shown (and shared in the URL) as 8 uppercase hex digits. */
function seedLabel(seed: number) {
  return seed.toString(16).toUpperCase().padStart(8, '0')
}

/** `#1A2B3C4D` in the URL replays that exact dungeon. */
function seedFromUrl() {
  const m = /^#([0-9a-f]{1,8})$/i.exec(location.hash)
  return m ? parseInt(m[1], 16) >>> 0 : null
}
