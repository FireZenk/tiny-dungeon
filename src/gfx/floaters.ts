import { drawText, GLYPH_H, textWidth } from '../engine/font'
import { easeOutQuad } from '../engine/math'
import { PALETTE as P } from '../palette'
import type { Hit } from '../world/combat'
import { TILE } from './tileset'

const LIFE = 0.75 // seconds on screen
const RISE = 13 // px
const DRIFT = 8 // px sideways, so back-to-back hits don't pile up

interface Floater {
  text: string
  color: string
  scale: number
  /** Map pixels: horizontal center and starting height. */
  x: number
  y: number
  side: 1 | -1
  /** 0 to 1 over its life; negative while waiting for the blow to land. */
  t: number
}

/** Damage numbers that pop out of whoever got hit, drift up and fade. */
export class Floaters {
  private items: Floater[] = []
  private side: 1 | -1 = 1

  clear() {
    this.items = []
  }

  /** Show a hit on the creature at tile `tx`,`ty`, `delay` seconds from now. */
  hit({ damage, crit }: Hit, tx: number, ty: number, color: string, delay: number) {
    this.text(damage ? `${damage}` : 'MISS', tx, ty, damage ? color : P.boneShade, delay, crit ? 2 : 1)
  }

  /** Any short text popping out of tile `tx`,`ty`: healing, pickups. */
  text(text: string, tx: number, ty: number, color: string, delay = 0, scale = 1) {
    this.side = this.side === 1 ? -1 : 1
    this.items.push({
      text,
      color,
      scale,
      x: tx * TILE + TILE / 2,
      y: ty * TILE + 4 - GLYPH_H * scale, // just over the sprite's head
      side: this.side,
      t: -delay / LIFE,
    })
  }

  update(dt: number) {
    for (const f of this.items) f.t += dt / LIFE
    this.items = this.items.filter((f) => f.t < 1)
  }

  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number) {
    for (const f of this.items) {
      if (f.t < 0) continue
      const k = easeOutQuad(f.t)
      const x = Math.round(f.x + f.side * DRIFT * k - textWidth(f.text, f.scale) / 2) - camX
      const y = Math.round(f.y - RISE * k) - camY
      ctx.globalAlpha = Math.min(1, (1 - f.t) * 3)
      // Outlined on all sides: numbers have to read over any tile or sprite.
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) drawText(ctx, f.text, x + ox, y + oy, P.void, f.scale)
      drawText(ctx, f.text, x, y, f.color, f.scale)
    }
    ctx.globalAlpha = 1
  }
}
