import { hash } from '../engine/math'
import { VIEW_H, VIEW_W } from '../engine/screen'
import type { Vision } from '../world/fov'
import { T, type TileMap } from '../world/tilemap'
import {
  FLOOR_VARIANTS,
  OPEN_E,
  OPEN_N,
  OPEN_S,
  OPEN_W,
  TILE,
  TORCH_FRAMES,
  type Tileset,
} from './tileset'

export interface TorchLight {
  /** Screen-space position of the flame. */
  x: number
  y: number
  /** Cell the torch hangs on. */
  tx: number
  ty: number
  /** Stable per-torch phase so torches don't flicker in sync. */
  seed: number
}

/**
 * Turns a logical TileMap into layered sprites once ("baking" autotiling,
 * variants and decor), then each frame blits only the tiles inside the
 * camera view.
 */
export class TileRenderer {
  private readonly tileset: Tileset
  private map: TileMap | null = null
  private layers: string[][] = []
  private torches = new Map<number, number>() // cell index -> seed

  constructor(tileset: Tileset) {
    this.tileset = tileset
  }

  setMap(map: TileMap) {
    this.map = map
    this.layers = []
    this.torches.clear()
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) this.layers.push(this.bakeCell(map, x, y))
    }
  }

  private bakeCell(map: TileMap, x: number, y: number): string[] {
    const t = map.get(x, y)
    const h = hash(x, y)

    if (t === T.Wall) {
      // 3/4 view: a wall with walkable ground south shows its brick face.
      if (map.isOpen(x, y + 1)) {
        const torch = h % 5 === 0 && !this.torches.has(y * map.w + x - 1)
        if (torch) this.torches.set(y * map.w + x, h)
        const variant = torch ? 0 : h % 5 === 1 ? 1 : h % 9 === 2 ? 2 : 0
        return [`wall${variant}`]
      }
      let mask = 0
      if (map.isOpen(x, y - 1)) mask |= OPEN_N
      if (map.isOpen(x + 1, y)) mask |= OPEN_E
      if (map.isOpen(x, y + 1)) mask |= OPEN_S
      if (map.isOpen(x - 1, y)) mask |= OPEN_W
      return [`top${mask}`]
    }

    if (t === T.Void) return []
    if (t === T.Door) return ['door']

    const layers = [t === T.Stairs ? 'stairs' : `floor${pickFloor(h)}`]
    if (t === T.Floor) {
      const d = h % 97
      if (d < 3) layers.push('bones')
      else if (d < 5) layers.push('skull')
      else if (d < 14) layers.push('pebbles')
    }
    // Ambient occlusion: walls cast soft shadows onto the floor below / right.
    if (map.get(x, y - 1) === T.Wall) layers.push('shadowTop')
    if (map.get(x - 1, y) === T.Wall) layers.push('shadowLeft')
    return layers
  }

  /**
   * Draw every tile intersecting the view whose top-left is at (camX, camY).
   * With `vision`, unexplored tiles are skipped and torches out of sight freeze.
   */
  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number, time: number, vision: Vision | null) {
    const { map, tileset } = this
    if (!map) return
    const [x0, y0, x1, y1] = visibleRange(map, camX, camY)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (vision && !vision.knows(x, y)) continue
        const i = y * map.w + x
        const px = x * TILE - camX
        const py = y * TILE - camY
        for (const name of this.layers[i]) tileset.draw(ctx, name, px, py)
        const seed = this.torches.get(i)
        if (seed !== undefined) {
          const frame = !vision || vision.sees(x, y) ? Math.floor(time * 8 + seed) % TORCH_FRAMES : 0
          tileset.draw(ctx, `torch${frame}`, px, py)
        }
      }
    }
  }

  /** Torches near the view, for the lighting pass. */
  visibleTorches(camX: number, camY: number, margin = 48): TorchLight[] {
    const { map } = this
    if (!map) return []
    const out: TorchLight[] = []
    for (const [i, seed] of this.torches) {
      const tx = i % map.w
      const ty = Math.floor(i / map.w)
      const x = tx * TILE + 8 - camX
      const y = ty * TILE + 4 - camY
      if (x > -margin && y > -margin && x < VIEW_W + margin && y < VIEW_H + margin) out.push({ x, y, tx, ty, seed })
    }
    return out
  }
}

/** Mostly plain flagstones, with rarer variants sprinkled in. */
function pickFloor(h: number) {
  const r = (h >>> 4) % 12
  return r < 6 ? 0 : r < 9 ? 1 : r < 11 ? 3 : Math.min(2, FLOOR_VARIANTS - 1)
}

function visibleRange(map: TileMap, camX: number, camY: number) {
  return [
    Math.max(0, Math.floor(camX / TILE)),
    Math.max(0, Math.floor(camY / TILE)),
    Math.min(map.w - 1, Math.floor((camX + VIEW_W - 1) / TILE)),
    Math.min(map.h - 1, Math.floor((camY + VIEW_H - 1) / TILE)),
  ]
}
