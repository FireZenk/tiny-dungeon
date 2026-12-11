import { lerp } from '../engine/math'
import type { Vision } from '../world/fov'
import { TILE } from './tileset'

const SUB = 2 // fog texels per tile side: the blur at the edge spans half a tile
const PAD = 1 // extra ring of solid fog so the map border never blends with nothing
const REVEAL_TIME = 0.18 // seconds for a tile to fade in
const FORGET_TIME = 0.4 // ...and to settle into memory once out of sight
const MEMORY_ALPHA = 0.58
const UNSEEN_RGB = [13, 11, 20] // PALETTE.void
const MEMORY_RGB = [17, 18, 42] // remembered places turn cold and blue

/**
 * Fog of war overlay. Each tile eases between unseen (solid), remembered
 * (a cold tint) and visible (clear); the result is painted into a tiny texture
 * and stretched over the map with smoothing, which gives soft fog edges for
 * the price of a single `drawImage`.
 */
export class Fog {
  private vision!: Vision
  private lit = new Float32Array(0) // 0..1, eased "in sight"
  private known = new Float32Array(0) // 0..1, eased "explored"
  private canvas = document.createElement('canvas')
  private ctx: CanvasRenderingContext2D
  private image!: ImageData

  constructor() {
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser')
    this.ctx = ctx
  }

  /** Start a new floor fully covered. */
  reset(vision: Vision) {
    const { w, h } = vision.map
    this.vision = vision
    this.lit = new Float32Array(w * h)
    this.known = new Float32Array(w * h)
    this.canvas.width = (w + PAD * 2) * SUB
    this.canvas.height = (h + PAD * 2) * SUB
    this.image = this.ctx.createImageData(this.canvas.width, this.canvas.height)
    for (let y = -PAD; y < h + PAD; y++) {
      for (let x = -PAD; x < w + PAD; x++) this.paint(x, y, 0, 0)
    }
    this.ctx.putImageData(this.image, 0, 0)
  }

  /** Ease every tile toward its current state, repainting only what changed. */
  update(dt: number) {
    const { w, h } = this.vision.map
    let dirty = false
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        const lit = this.vision.sees(x, y) ? 1 : 0
        const known = this.vision.knows(x, y) ? 1 : 0
        if (this.lit[i] === lit && this.known[i] === known) continue
        this.lit[i] = approach(this.lit[i], lit, dt / (lit ? REVEAL_TIME : FORGET_TIME))
        this.known[i] = approach(this.known[i], known, dt / REVEAL_TIME)
        this.paint(x, y, this.lit[i], this.known[i])
        dirty = true
      }
    }
    if (dirty) this.ctx.putImageData(this.image, 0, 0)
  }

  /** How lit a tile is on screen right now, 0..1 and eased. */
  litAt(x: number, y: number) {
    return this.lit[y * this.vision.map.w + x]
  }

  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number) {
    const size = TILE / SUB
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(
      this.canvas,
      -PAD * TILE - camX,
      -PAD * TILE - camY,
      this.canvas.width * size,
      this.canvas.height * size,
    )
    ctx.imageSmoothingEnabled = false
  }

  /** Write one tile's SUB×SUB block of texels. */
  private paint(x: number, y: number, lit: number, known: number) {
    const { data, width } = this.image
    const alpha = lerp(lerp(1, MEMORY_ALPHA, known), 0, lit)
    for (let sy = 0; sy < SUB; sy++) {
      for (let sx = 0; sx < SUB; sx++) {
        const p = (((y + PAD) * SUB + sy) * width + (x + PAD) * SUB + sx) * 4
        for (let c = 0; c < 3; c++) data[p + c] = lerp(UNSEEN_RGB[c], MEMORY_RGB[c], known)
        data[p + 3] = alpha * 255
      }
    }
  }
}

function approach(v: number, target: number, step: number) {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step)
}
