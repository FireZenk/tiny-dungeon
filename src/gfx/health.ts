import { approach } from '../engine/math'
import { PALETTE as P } from '../palette'
import type { Fighter } from '../world/combat'

const DRAIN_TIME = 0.8 // seconds for the pale trail to empty a full bar

/**
 * Health bar that drops when a blow visibly lands, not when the simulation
 * resolves it, and leaves a pale trail behind showing how much it hurt.
 */
export class HealthBar {
  private readonly fighter: Fighter
  private trail: number
  private delay = 0
  /** Health as currently shown. */
  hp: number

  constructor(fighter: Fighter) {
    this.fighter = fighter
    this.hp = this.trail = fighter.hp
  }

  /** Keep showing the old value for `seconds`, until the blow connects. */
  hold(seconds: number) {
    this.delay = seconds
  }

  update(dt: number) {
    this.delay = Math.max(0, this.delay - dt)
    if (this.delay === 0) this.hp = this.fighter.hp
    this.trail = Math.max(this.hp, approach(this.trail, this.hp, (dt / DRAIN_TIME) * this.fighter.maxHp))
  }

  draw(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
    // Never round a survivor down to an empty bar.
    const px = (hp: number) => Math.ceil((hp / this.fighter.maxHp) * w)
    ctx.fillStyle = P.void
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2)
    ctx.fillStyle = P.stoneLight
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = P.bone
    ctx.fillRect(x, y, px(this.trail), h)
    ctx.fillStyle = color
    ctx.fillRect(x, y, px(this.hp), h)
  }
}
