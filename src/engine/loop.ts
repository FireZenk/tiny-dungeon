/**
 * Fixed-timestep game loop ("fix your timestep"): simulation always advances
 * in constant `STEP` slices, rendering happens once per animation frame with
 * an interpolation factor so motion stays smooth at any refresh rate.
 */
export const STEP = 1 / 60
const MAX_FRAME = 0.25 // clamp long stalls (tab switch, breakpoint) to avoid a spiral of death

export interface LoopStats {
  fps: number
  ups: number
}

export interface LoopHandlers {
  update: (dt: number) => void
  render: (alpha: number) => void
}

export class GameLoop {
  readonly stats: LoopStats = { fps: 0, ups: 0 }
  paused = false

  private acc = 0
  private last = 0
  private raf = 0
  private frames = 0
  private updates = 0
  private statsTimer = 0
  private readonly handlers: LoopHandlers

  constructor(handlers: LoopHandlers) {
    this.handlers = handlers
  }

  start() {
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.tick)
  }

  stop() {
    cancelAnimationFrame(this.raf)
  }

  private tick = (now: number) => {
    const frame = Math.min((now - this.last) / 1000, MAX_FRAME)
    this.last = now

    if (!this.paused) {
      this.acc += frame
      while (this.acc >= STEP) {
        this.handlers.update(STEP)
        this.acc -= STEP
        this.updates++
      }
    }

    this.handlers.render(this.paused ? 1 : this.acc / STEP)
    this.frames++

    this.statsTimer += frame
    if (this.statsTimer >= 1) {
      this.stats.fps = Math.round(this.frames / this.statsTimer)
      this.stats.ups = Math.round(this.updates / this.statsTimer)
      this.frames = this.updates = this.statsTimer = 0
    }

    this.raf = requestAnimationFrame(this.tick)
  }
}
