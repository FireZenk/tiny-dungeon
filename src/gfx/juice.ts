import { approach } from '../engine/math'

/** Seconds a struck sprite stays solid white. */
export const FLASH_TIME = 0.09

const SHAKE_MAX = 4 // px at full trauma
const SHAKE_DECAY = 2.2 // trauma lost per second
const SHAKE_SPEED = 38 // how fast the offset wanders

// Players who asked their OS for less motion still get flashes and particles.
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Trauma-based screen shake: hits add trauma, trauma decays, and the offset
 * grows with its square, so small knocks stay subtle and big ones really kick.
 * Smooth noise instead of white noise keeps it from looking like jitter.
 */
export class Shake {
  private trauma = 0
  private t = 0
  private pending: { at: number; amount: number }[] = []

  /** Kick the camera now, or `delay` seconds from now (when a blow lands). */
  add(amount: number, delay = 0) {
    if (delay > 0) this.pending.push({ at: delay, amount })
    else this.trauma = Math.min(1, this.trauma + amount)
  }

  clear() {
    this.trauma = 0
    this.pending = []
  }

  update(dt: number) {
    this.t += dt
    this.trauma = approach(this.trauma, 0, dt * SHAKE_DECAY)
    for (const p of this.pending) if ((p.at -= dt) <= 0) this.add(p.amount)
    this.pending = this.pending.filter((p) => p.at > 0)
  }

  /** Whole-pixel camera offset for this frame. */
  get offset() {
    if (calm || this.trauma === 0) return { x: 0, y: 0 }
    const k = this.trauma * this.trauma * SHAKE_MAX
    const s = this.t * SHAKE_SPEED
    return {
      x: Math.round(k * (Math.sin(s) * 0.6 + Math.sin(s * 2.3 + 1.7) * 0.4)),
      y: Math.round(k * (Math.sin(s * 1.3 + 4.1) * 0.6 + Math.sin(s * 3.1) * 0.4)),
    }
  }
}

/** A one-pixel (or two) speck of something: blood, slime, bone, dust, sparks. */
interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  /** Where it lands and stops bouncing, in map pixels. */
  ground: number
  color: string
  size: number
  life: number
  t: number
  /** Drawn above the lighting pass, so it reads as giving off light. */
  glow: boolean
}

export interface Burst {
  /** Map pixels: where it bursts and the floor height it falls back to. */
  x: number
  y: number
  ground: number
  colors: readonly string[]
  count: number
  /** Initial speed in px/s, and a bias along the blow's direction. */
  speed: number
  dx?: number
  dy?: number
  gravity?: boolean
  glow?: boolean
  life?: number
}

const GRAVITY = 260 // px/s²
const MAX_PARTICLES = 400

/** Fire-and-forget pixel particles that arc, bounce once and fade on the floor. */
export class Particles {
  private items: Particle[] = []
  private pending: { at: number; burst: Burst }[] = []

  clear() {
    this.items = []
    this.pending = []
  }

  /** Spawn a burst now, or `delay` seconds from now (when a blow lands). */
  burst(b: Burst, delay = 0) {
    if (delay > 0) {
      this.pending.push({ at: delay, burst: b })
      return
    }
    const { dx = 0, dy = 0 } = b
    for (let i = 0; i < b.count; i++) {
      const a = Math.random() * Math.PI * 2
      const v = b.speed * (0.4 + Math.random() * 0.6)
      this.items.push({
        x: b.x,
        y: b.y,
        vx: Math.cos(a) * v + dx * b.speed * 0.8,
        vy: Math.sin(a) * v + dy * b.speed * 0.8 - (b.gravity === false ? 0 : b.speed * 0.6),
        ground: b.ground + Math.round((Math.random() - 0.5) * 4),
        color: b.colors[i % b.colors.length],
        size: Math.random() < 0.25 ? 2 : 1,
        life: (b.life ?? 0.6) * (0.6 + Math.random() * 0.6),
        t: 0,
        glow: b.glow ?? false,
      })
    }
    if (this.items.length > MAX_PARTICLES) this.items.splice(0, this.items.length - MAX_PARTICLES)
  }

  update(dt: number) {
    for (const p of this.pending) p.at -= dt
    const due = this.pending.filter((p) => p.at <= 0)
    this.pending = this.pending.filter((p) => p.at > 0)
    for (const p of due) this.burst(p.burst)

    for (const p of this.items) {
      p.t += dt / p.life
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.glow) {
        // Sparks float and slow down instead of falling.
        p.vx *= 1 - dt * 4
        p.vy *= 1 - dt * 4
        continue
      }
      p.vy += GRAVITY * dt
      if (p.y > p.ground && p.vy > 0) {
        p.y = p.ground
        p.vy *= -0.3 // one small bounce, then it settles
        p.vx *= 0.5
      }
    }
    this.items = this.items.filter((p) => p.t < 1)
  }

  /** Draw the lit (`glow` false) or glowing (`glow` true) layer. */
  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number, glow: boolean) {
    for (const p of this.items) {
      if (p.glow !== glow) continue
      ctx.globalAlpha = Math.min(1, (1 - p.t) * 2.5)
      ctx.fillStyle = p.color
      ctx.fillRect(Math.round(p.x) - camX, Math.round(p.y) - camY, p.size, p.size)
    }
    ctx.globalAlpha = 1
  }
}
