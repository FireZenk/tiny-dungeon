/** Seconds to slide one tile, and to lunge at something and spring back. */
export const STEP_TIME = 0.1
export const BUMP_TIME = 0.14
export const IMPACT_TIME = BUMP_TIME / 2 // when a lunge connects
const LUNGE = 3 // px

// 8×8 creatures sit inside their 16×16 tile, feet a little below center.
export const SPRITE_X = 4
export const SPRITE_Y = 5

/** '.' is transparent, any other letter indexes the sprite's colors. */
export type Colors = Record<string, string>

/** Blit a letter-grid sprite with a small contact shadow under it, optionally flashed one solid color. */
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: string[],
  colors: Colors,
  x: number,
  y: number,
  flip = false,
  lift = 0, // px off the ground: the shadow stays put
  tint?: string, // paint every pixel this color (hit flash)
) {
  const w = sprite[0].length
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.fillRect(x + 1, y + sprite.length, w - 2, 1)
  sprite.forEach((row, sy) => {
    for (let sx = 0; sx < row.length; sx++) {
      const color = colors[row[sx]]
      if (!color) continue
      ctx.fillStyle = tint ?? color
      ctx.fillRect(x + (flip ? w - 1 - sx : sx), y + sy - lift, 1, 1)
    }
  })
}

/** Out-and-back offset in pixels along a lunge, `t` from 0 to 1. */
export function lungeOffset(t: number) {
  return Math.sin(t * Math.PI) * LUNGE
}
