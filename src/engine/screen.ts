/**
 * Pixel-perfect screen: the game draws into a small fixed-size backbuffer
 * which is scaled up to the window by the largest integer factor that fits,
 * so every game pixel stays a crisp square.
 */
export const VIEW_W = 320
export const VIEW_H = 180

export class Screen {
  readonly canvas: HTMLCanvasElement
  readonly ctx: CanvasRenderingContext2D
  scale = 1

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = VIEW_W
    this.canvas.height = VIEW_H
    this.canvas.setAttribute('aria-label', 'tiny-dungeon game screen')
    parent.appendChild(this.canvas)

    const ctx = this.canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser')
    ctx.imageSmoothingEnabled = false
    this.ctx = ctx

    this.fit()
    window.addEventListener('resize', () => this.fit())
  }

  /** Resize the CSS box to the biggest integer multiple of the view size. */
  private fit() {
    const dpr = window.devicePixelRatio || 1
    const maxScale = Math.min(
      (window.innerWidth * dpr) / VIEW_W,
      (window.innerHeight * dpr) / VIEW_H,
    )
    this.scale = Math.max(1, Math.floor(maxScale))
    this.canvas.style.width = `${(VIEW_W * this.scale) / dpr}px`
    this.canvas.style.height = `${(VIEW_H * this.scale) / dpr}px`
  }
}
