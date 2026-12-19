import { VIEW_H, VIEW_W } from '../engine/screen'
import { PALETTE as P } from '../palette'
import type { Colors } from './sprites'

/** 5×5 HUD icons. '.' transparent, letters index the icon's colors. */
export type IconName = 'heart' | 'coin' | 'sword' | 'skull' | 'wing' | 'mute'

const ICONS: Record<IconName, { rows: string[]; colors: Colors }> = {
  heart: { rows: ['rr.rr', 'rwrrr', 'rrrrr', '.rrr.', '..r..'], colors: { r: P.blood, w: P.wound } },
  coin: { rows: ['.ggg.', 'gyggg', 'gyggd', 'ggggd', '.ddd.'], colors: { g: P.gold, y: P.flame, d: P.ember } },
  sword: { rows: ['....b', '...b.', 'h.b..', '.h...', 'g.h..'], colors: { b: P.bone, h: P.boneShade, g: P.ember } },
  skull: { rows: ['.bbb.', 'bbbbb', 'b.b.b', 'bbbbb', '.b.b.'], colors: { b: P.bone } },
  wing: { rows: ['s....', 'ss...', 'sss.l', '.ssll', '..lll'], colors: { s: P.skyLight, l: P.sky } },
  mute: { rows: ['.w..r', 'ww.r.', 'www..', 'ww.r.', '.w..r'], colors: { w: P.boneShade, r: P.blood } },
}

/** Blit a HUD icon, no shadow: it sits on a panel, not on the floor. */
export function drawHudIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number) {
  const { rows, colors } = ICONS[name]
  rows.forEach((row, sy) => {
    for (let sx = 0; sx < row.length; sx++) {
      const color = colors[row[sx]]
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(x + sx, y + sy, 1, 1)
    }
  })
}

/** A dark glass plate with a thin bevel, so the HUD reads over any floor. */
export function drawPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(13, 11, 20, 0.72)'
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = P.stoneEdge
  ctx.fillRect(x + 1, y, w - 2, 1)
  ctx.fillStyle = P.stoneDark
  ctx.fillRect(x + 1, y + h - 1, w - 2, 1)
}

/**
 * Blood creeping in from the screen edges, `k` from 0 (none) to 1 (thick):
 * nested frames, each fainter than the one outside it.
 */
export function drawVignette(ctx: CanvasRenderingContext2D, k: number, color: string = P.blood) {
  if (k <= 0) return
  const bands = 6
  ctx.fillStyle = color
  for (let i = 0; i < bands; i++) {
    ctx.globalAlpha = k * 0.32 * (1 - i / bands)
    const d = i * 3
    ctx.fillRect(d, d, VIEW_W - 2 * d, 3)
    ctx.fillRect(d, VIEW_H - d - 3, VIEW_W - 2 * d, 3)
    ctx.fillRect(d, d + 3, 3, VIEW_H - 2 * d - 6)
    ctx.fillRect(VIEW_W - d - 3, d + 3, 3, VIEW_H - 2 * d - 6)
  }
  ctx.globalAlpha = 1
}
