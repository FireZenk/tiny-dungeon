import { drawText, drawTextCentered, textWidth } from '../engine/font'
import { clamp, easeOutQuad } from '../engine/math'
import { VIEW_H, VIEW_W } from '../engine/screen'
import { PALETTE as P } from '../palette'
import { type RunResult, score } from '../world/records'
import { drawHudIcon } from './hud'
import { TILE, TORCH_FRAMES, type Tileset } from './tileset'

const CX = VIEW_W / 2

/** Draw `text` at `scale` centered on `cx`, with a thick ember underside and a black drop shadow. */
function drawLogoLine(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, scale: number) {
  const x = Math.round(cx - textWidth(text, scale) / 2)
  drawText(ctx, text, x + 1, y + scale + 1, '#000', scale)
  drawText(ctx, text, x, y + 2, P.blood, scale)
  drawText(ctx, text, x, y + 1, P.ember, scale)
  drawText(ctx, text, x, y, P.flame, scale)
}

/** A torch on its patch of wall, glowing. */
function drawTorch(ctx: CanvasRenderingContext2D, tileset: Tileset, x: number, y: number, time: number, seed: number) {
  const flick = 1 + 0.08 * Math.sin(time * 11 + seed) + 0.05 * Math.sin(time * 27 + seed * 3)
  const glow = ctx.createRadialGradient(x + TILE / 2, y + 4, 0, x + TILE / 2, y + 4, 30 * flick)
  glow.addColorStop(0, 'rgba(255, 190, 110, 0.35)')
  glow.addColorStop(1, 'rgba(255, 190, 110, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(x - 24, y - 24, TILE + 48, TILE + 48)
  const frame = Math.floor(time * 8 + seed) % TORCH_FRAMES
  tileset.draw(ctx, `torch${frame}`, x, y)
}

export interface TitleState {
  time: number
  seed: string
  best: RunResult | null
  muted: boolean
  tileset: Tileset
}

/** Title card over the slowly drifting first floor. */
export function drawTitle(ctx: CanvasRenderingContext2D, s: TitleState) {
  // Darker at the edges than in the middle, like looking down a stairwell.
  const veil = ctx.createRadialGradient(CX, 70, 20, CX, 90, 200)
  veil.addColorStop(0, 'rgba(13, 11, 20, 0.62)')
  veil.addColorStop(1, 'rgba(13, 11, 20, 0.95)')
  ctx.fillStyle = veil
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)

  // The logo settles in from above on load.
  const drop = Math.round(8 * (1 - easeOutQuad(clamp(s.time / 0.8, 0, 1))))
  drawTorch(ctx, s.tileset, 56, 30 - drop, s.time, 0)
  drawTorch(ctx, s.tileset, VIEW_W - 56 - TILE, 30 - drop, s.time, 2.1)
  drawLogoLine(ctx, 'TINY', CX, 18 - drop, 4)
  drawLogoLine(ctx, 'DUNGEON', CX, 42 - drop, 4)
  drawTextCentered(ctx, 'A TINY ROGUELIKE - HOW DEEP CAN YOU GO?', CX, 72, P.dim)

  if (Math.sin(s.time * 4) > -0.4) drawTextCentered(ctx, 'PRESS ENTER TO DESCEND', CX, 92, P.ember, 1)
  // A little blade on each side of the prompt.
  drawHudIcon(ctx, 'sword', CX - 56, 92)
  drawHudIcon(ctx, 'sword', CX + 51, 92)

  if (s.best) {
    const { depth, kills, gold } = s.best
    drawTextCentered(ctx, `BEST  FLOOR ${depth} - ${kills} KILLS - ${gold} GOLD - SCORE ${score(s.best)}`, CX, 112, P.bone)
  } else {
    drawTextCentered(ctx, 'NO ONE HAS COME BACK UP YET', CX, 112, P.boneShade)
  }
  drawTextCentered(ctx, `SEED ${s.seed}  -  N REROLL`, CX, 122, P.dim)

  drawTextCentered(ctx, 'WASD MOVE/ATTACK  SPACE WAIT  1-6 ITEMS  M MAP', CX, VIEW_H - 22, P.boneShade)
  drawTextCentered(ctx, `X SOUND ${s.muted ? 'OFF' : 'ON'}  -  P PAUSE`, CX, VIEW_H - 13, s.muted ? P.dim : P.boneShade)
}

/** Game-over timeline (seconds after the hero visibly falls). */
const DEATH_FADE = 0.6
const ROWS_AT = DEATH_FADE + 0.5
const ROW_GAP = 0.32
const COUNT_TIME = 0.28
const STAT_ROWS = 5
/** When the last stat row has finished counting up and the prompt shows. */
export const GAME_OVER_READY = ROWS_AT + STAT_ROWS * ROW_GAP + COUNT_TIME

/** How many stat rows have started showing `t` seconds in. */
export function rowsShown(t: number) {
  return clamp(Math.floor((t - ROWS_AT) / ROW_GAP) + 1, 0, STAT_ROWS)
}

export interface GameOverState {
  t: number
  time: number
  run: RunResult
  killer: string | null
  floorName: string
  best: RunResult | null
  newBest: boolean
}

/** The end of the road: how it ended, how far it got, and another go. */
export function drawGameOver(ctx: CanvasRenderingContext2D, s: GameOverState) {
  const { t, run } = s
  const k = clamp(t / DEATH_FADE, 0, 1)
  ctx.globalAlpha = k
  ctx.fillStyle = 'rgba(13, 11, 20, 0.72)'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  const fall = Math.round(6 * (1 - easeOutQuad(k)))
  drawTextCentered(ctx, 'YOU DIED', CX, 18 - fall, P.blood, 3)
  const cause = s.killer ? `SLAIN BY A ${s.killer.toUpperCase()}` : 'YOUR LIGHT GOES OUT'
  drawTextCentered(ctx, cause, CX, 42, P.ember)
  drawTextCentered(ctx, `ON FLOOR ${run.depth} - ${s.floorName}`, CX, 50, P.dim)
  ctx.globalAlpha = 1

  const rows: [string, number, string][] = [
    ['FLOOR', run.depth, P.flame],
    ['KILLS', run.kills, P.bone],
    ['GOLD', run.gold, P.gold],
    ['TURNS', run.turns, P.bone],
    ['SCORE', score(run), P.flame],
  ]
  const left = CX - 56
  const right = CX + 56
  rows.forEach(([label, value, color], i) => {
    const start = ROWS_AT + i * ROW_GAP
    if (t < start) return
    const y = 64 + i * 10 + (i === STAT_ROWS - 1 ? 3 : 0)
    // Numbers tick up from zero.
    const shown = Math.round(value * easeOutQuad(clamp((t - start) / COUNT_TIME, 0, 1)))
    const num = `${shown}`
    drawText(ctx, label, left, y, P.boneShade)
    // Dotted leader between the label and its number.
    ctx.fillStyle = P.stoneEdge
    for (let x = left + textWidth(label) + 3; x < right - textWidth(num) - 3; x += 2) ctx.fillRect(x, y + 4, 1, 1)
    drawText(ctx, num, right - textWidth(num), y, color)
    if (i === STAT_ROWS - 2) {
      ctx.fillStyle = P.stoneEdge
      ctx.fillRect(left, y + 8, right - left, 1)
    }
  })

  if (t < GAME_OVER_READY) return
  if (s.newBest) {
    if (Math.sin(s.time * 8) > -0.3) drawTextCentered(ctx, 'NEW BEST RUN!', CX, 122, P.flame)
  } else if (s.best) {
    drawTextCentered(ctx, `BEST SCORE ${score(s.best)} - FLOOR ${s.best.depth}`, CX, 122, P.dim)
  }
  drawTextCentered(ctx, 'ENTER  NEW DUNGEON', CX, 140, P.ember)
  drawTextCentered(ctx, 'R  SAME SEED AGAIN', CX, 149, P.boneShade)
}
