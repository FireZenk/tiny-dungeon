import { mulberry32 } from '../engine/math'
import { PALETTE as P } from '../palette'

/**
 * Pixel-art tileset, painted once at startup into a single atlas canvas.
 * Every tile is either hand-drawn from letter grids or "procedurally
 * hand-drawn" with a seeded RNG, so the art ships as code (no image assets)
 * and is identical on every load. Draw calls then just blit 16×16 slices.
 */
export const TILE = 16
const ATLAS_COLS = 8

/** Letters used by hand-drawn grids and painter calls; '.' is transparent. */
const INK: Record<string, string> = {
  k: P.void,
  d: P.stoneDark,
  s: P.stone,
  l: P.stoneLight,
  h: P.stoneEdge,
  b: P.bone,
  B: P.boneShade,
  e: P.ember,
  f: P.flame,
  r: P.blood,
  i: P.iron,
  w: P.wood,
  W: P.woodLight,
  m: P.moss,
  M: P.mossLight,
}

/** Wall-top neighbour mask: bit set = that side opens onto a walkable tile. */
export const OPEN_N = 1
export const OPEN_E = 2
export const OPEN_S = 4
export const OPEN_W = 8

export const FLOOR_VARIANTS = 4
export const WALL_VARIANTS = 3
export const TORCH_FRAMES = 3

/** Draws into one atlas slot with tile-local coordinates. */
class Painter {
  private readonly ctx: CanvasRenderingContext2D
  private readonly ox: number
  private readonly oy: number
  readonly rand: () => number

  constructor(ctx: CanvasRenderingContext2D, ox: number, oy: number, seed: number) {
    this.ctx = ctx
    this.ox = ox
    this.oy = oy
    this.rand = mulberry32(seed)
  }

  int(n: number) {
    return Math.floor(this.rand() * n)
  }

  /** `c` is an INK letter or any CSS colour (used for alpha overlays). */
  rect(x: number, y: number, w: number, h: number, c: string) {
    this.ctx.fillStyle = INK[c] ?? c
    this.ctx.fillRect(this.ox + x, this.oy + y, w, h)
  }

  px(x: number, y: number, c: string) {
    this.rect(x, y, 1, 1, c)
  }

  sprite(rows: string[], x: number, y: number) {
    rows.forEach((row, sy) => {
      for (let sx = 0; sx < row.length; sx++) {
        if (row[sx] !== '.') this.px(x + sx, y + sy, row[sx])
      }
    })
  }
}

// ── Floors ──────────────────────────────────────────────────────────────────

/** Flagstone layouts as [x, y, w, h] slabs. */
const FLOOR_LAYOUTS: [number, number, number, number][][] = [
  [[0, 0, 8, 8], [8, 0, 8, 8], [0, 8, 8, 8], [8, 8, 8, 8]],
  [[0, 0, 10, 8], [10, 0, 6, 8], [0, 8, 5, 8], [5, 8, 11, 8]],
  [[0, 0, 16, 16]],
  [[0, 0, 6, 5], [6, 0, 5, 5], [11, 0, 5, 5], [0, 5, 4, 6], [4, 5, 7, 6], [11, 5, 5, 6], [0, 11, 8, 5], [8, 11, 8, 5]],
]

const CRACK = [[4, 3], [5, 4], [5, 5], [6, 6], [7, 6], [8, 7], [8, 8], [9, 9], [10, 9], [10, 10], [11, 11]]

function paintFloor(p: Painter, variant: number) {
  p.rect(0, 0, TILE, TILE, 'd')
  for (const [x, y, w, h] of FLOOR_LAYOUTS[variant]) {
    // Light from the top-left: lit top/left edge, grout on the bottom/right.
    p.rect(x, y, w, 1, 's')
    p.rect(x, y, 1, h, 's')
    p.rect(x + w - 1, y, 1, h, 'k')
    p.rect(x, y + h - 1, w, 1, 'k')
  }
  if (variant === 2) {
    for (const [x, y] of CRACK) {
      p.px(x, y, 'k')
      p.px(x, y + 1, 's')
    }
  }
  for (let i = 0; i < 5; i++) p.px(1 + p.int(14), 1 + p.int(14), p.rand() < 0.5 ? 'k' : 's')
}

// ── Walls ───────────────────────────────────────────────────────────────────

/** Front-facing brick wall, seen where a wall has floor right below it. */
function paintWallFace(p: Painter, variant: number) {
  p.rect(0, 0, TILE, TILE, 's')
  for (let row = 0; row < 4; row++) {
    const y = row * 4
    p.rect(0, y, TILE, 1, 'l')
    p.rect(0, y + 3, TILE, 1, 'd')
    for (let x = row % 2 ? 4 : 0; x < TILE; x += 8) p.rect(x, y, 1, 3, 'd')
  }
  // A couple of slightly darker bricks break the repetition.
  for (let i = 0; i < 2; i++) {
    const row = p.int(4)
    const bx = (row % 2 ? 4 : 0) + p.int(2) * 8
    p.rect(bx + 1, row * 4 + 1, 7, 2, 'd')
  }
  p.rect(0, 0, TILE, 1, 'h') // lip catching the light
  p.rect(0, TILE - 1, TILE, 1, 'k') // contact shadow with the floor

  if (variant === 1) {
    // Moss creeping up from the floor.
    for (let x = 0; x < TILE; x++) {
      if (p.rand() < 0.7) p.px(x, 14, p.rand() < 0.3 ? 'M' : 'm')
      if (p.rand() < 0.4) p.px(x, 13, 'm')
      if (p.rand() < 0.15) p.px(x, 12, 'M')
    }
  } else if (variant === 2) {
    // A broken brick with a dark hole.
    p.rect(9, 5, 6, 2, 'k')
    p.px(9, 5, 'd')
    p.px(14, 6, 'd')
    p.rect(10, 7, 4, 1, 'l')
  }
}

/** Top of a wall seen from above; rims outline the sides facing open floor. */
function paintWallTop(p: Painter, mask: number) {
  p.rect(0, 0, TILE, TILE, 'l')
  for (let i = 0; i < 7; i++) p.px(1 + p.int(14), 1 + p.int(14), p.rand() < 0.7 ? 's' : 'h')
  // Inner bevels first (lit N/W, shaded S/E), then the dark outline on top.
  if (mask & OPEN_N) p.rect(0, 1, TILE, 1, 'h')
  if (mask & OPEN_W) p.rect(1, 0, 1, TILE, 'h')
  if (mask & OPEN_S) p.rect(0, TILE - 2, TILE, 1, 's')
  if (mask & OPEN_E) p.rect(TILE - 2, 0, 1, TILE, 's')
  if (mask & OPEN_N) p.rect(0, 0, TILE, 1, 'k')
  if (mask & OPEN_W) p.rect(0, 0, 1, TILE, 'k')
  if (mask & OPEN_S) p.rect(0, TILE - 1, TILE, 1, 'k')
  if (mask & OPEN_E) p.rect(TILE - 1, 0, 1, TILE, 'k')
}

function paintDoor(p: Painter) {
  paintWallFace(p, 0)
  p.rect(3, 3, 10, 13, 'k')
  p.rect(4, 4, 8, 12, 'w')
  p.px(4, 4, 'k') // rounded arch
  p.px(11, 4, 'k')
  for (const x of [4, 7, 10]) p.rect(x, 5, 1, 11, 'W')
  for (const x of [6, 9]) p.rect(x, 5, 1, 11, 'k')
  p.rect(4, 7, 8, 1, 'i')
  p.rect(4, 12, 8, 1, 'i')
  p.px(10, 10, 'f')
  p.rect(3, 15, 10, 1, 'd')
}

function paintStairs(p: Painter) {
  paintFloor(p, 0)
  p.rect(2, 2, 12, 12, 'k')
  const ramp = ['h', 'l', 's', 'd']
  ramp.forEach((c, i) => {
    p.rect(3, 3 + i * 3, 10, 2, c)
    p.rect(3, 5 + i * 3, 10, 1, 'k')
  })
}

// ── Decor (transparent overlays) ────────────────────────────────────────────

const FLAMES = [
  ['..f..', '.ff..', '.fef.', 'feeef', 'feref', '.eee.'],
  ['...f.', '..ff.', '.fef.', 'feeef', 'feref', '.eee.'],
  ['.....', '..f..', '.fff.', 'feeff', 'ferrf', '.eee.'],
]
const BRACKET = ['.iii.', 'kiiik', '..i..', '..i..', '.kik.']
const BONES = ['b.......', '.bB..b..', '..bbbB..', '.b...bB.', 'b.....b.']
const SKULL = ['.bbbb.', 'bbbbbb', 'bkbbkb', 'bbbBbb', '.bBbB.']
const PEBBLES = ['.l....s', 'lh.....', '....l..', '...lhs.']

function paintTorch(p: Painter, frame: number) {
  p.sprite(FLAMES[frame], 6, 1)
  p.sprite(BRACKET, 6, 7)
}

function paintShadow(p: Painter, side: 'top' | 'left') {
  const alphas = [0.45, 0.28, 0.15, 0.06]
  alphas.forEach((a, i) => {
    const c = `rgba(0, 0, 0, ${a})`
    if (side === 'top') p.rect(0, i, TILE, 1, c)
    else p.rect(i, 0, 1, TILE, c)
  })
}

// ── Atlas ───────────────────────────────────────────────────────────────────

type Recipe = [name: string, paint: (p: Painter) => void]

function recipes(): Recipe[] {
  const list: Recipe[] = []
  for (let v = 0; v < FLOOR_VARIANTS; v++) list.push([`floor${v}`, (p) => paintFloor(p, v)])
  for (let v = 0; v < WALL_VARIANTS; v++) list.push([`wall${v}`, (p) => paintWallFace(p, v)])
  for (let m = 0; m < 16; m++) list.push([`top${m}`, (p) => paintWallTop(p, m)])
  list.push(['door', paintDoor], ['stairs', paintStairs])
  for (let f = 0; f < TORCH_FRAMES; f++) list.push([`torch${f}`, (p) => paintTorch(p, f)])
  list.push(
    ['bones', (p) => p.sprite(BONES, 4, 6)],
    ['skull', (p) => p.sprite(SKULL, 5, 6)],
    ['pebbles', (p) => p.sprite(PEBBLES, 5, 7)],
    ['shadowTop', (p) => paintShadow(p, 'top')],
    ['shadowLeft', (p) => paintShadow(p, 'left')],
  )
  return list
}

export class Tileset {
  readonly canvas: HTMLCanvasElement
  readonly names: string[] = []
  private readonly index = new Map<string, number>()

  constructor() {
    const list = recipes()
    this.canvas = document.createElement('canvas')
    this.canvas.width = ATLAS_COLS * TILE
    this.canvas.height = Math.ceil(list.length / ATLAS_COLS) * TILE
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser')

    list.forEach(([name, paint], i) => {
      const { sx, sy } = slot(i)
      // Seed by slot so each tile's "random" detail is fixed forever.
      paint(new Painter(ctx, sx, sy, 0x7d1e + i * 977))
      this.names.push(name)
      this.index.set(name, i)
    })
  }

  draw(ctx: CanvasRenderingContext2D, name: string, x: number, y: number) {
    const i = this.index.get(name)
    if (i === undefined) return
    const { sx, sy } = slot(i)
    ctx.drawImage(this.canvas, sx, sy, TILE, TILE, x, y, TILE, TILE)
  }
}

function slot(i: number) {
  return { sx: (i % ATLAS_COLS) * TILE, sy: Math.floor(i / ATLAS_COLS) * TILE }
}
