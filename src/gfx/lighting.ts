import { VIEW_H, VIEW_W } from '../engine/screen'

interface Light {
  x: number
  y: number
  r: number
  intensity: number
}

/**
 * Darkness mask with light holes punched out of it: fill an offscreen
 * buffer with near-black, erase radial gradients for every light, lay it
 * over the scene, then add a warm glow on top.
 */
export class Lighting {
  private readonly canvas: HTMLCanvasElement
  private readonly mask: CanvasRenderingContext2D
  private readonly lights: Light[] = []
  ambient = 0.55

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = VIEW_W
    this.canvas.height = VIEW_H
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser')
    this.mask = ctx
  }

  add(x: number, y: number, r: number, intensity = 1) {
    this.lights.push({ x, y, r, intensity })
  }

  apply(ctx: CanvasRenderingContext2D) {
    const m = this.mask
    m.globalCompositeOperation = 'source-over'
    m.clearRect(0, 0, VIEW_W, VIEW_H)
    m.fillStyle = `rgba(13, 11, 20, ${this.ambient})`
    m.fillRect(0, 0, VIEW_W, VIEW_H)

    m.globalCompositeOperation = 'destination-out'
    for (const { x, y, r, intensity } of this.lights) {
      const g = m.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(0, 0, 0, ${intensity})`)
      g.addColorStop(0.5, `rgba(0, 0, 0, ${intensity * 0.75})`)
      g.addColorStop(1, 'rgba(0, 0, 0, 0)')
      m.fillStyle = g
      m.fillRect(x - r, y - r, r * 2, r * 2)
    }
    ctx.drawImage(this.canvas, 0, 0)

    ctx.globalCompositeOperation = 'lighter'
    for (const { x, y, r, intensity } of this.lights) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.8)
      g.addColorStop(0, `rgba(255, 170, 90, ${0.16 * intensity})`)
      g.addColorStop(1, 'rgba(255, 170, 90, 0)')
      ctx.fillStyle = g
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
    ctx.globalCompositeOperation = 'source-over'
    this.lights.length = 0
  }
}
