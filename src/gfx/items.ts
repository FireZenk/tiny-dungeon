import { PALETTE as P } from '../palette'
import type { Item, ItemKind } from '../world/items'
import { type Colors, drawSprite, SPRITE_X, SPRITE_Y } from './sprites'

interface Look {
  sprite: string[]
  colors: Colors
  /** Main color, for pickup sparkles and messages. */
  tint: string
  /** Potions give off a faint light in the dark. */
  glow: boolean
}

// 8×8 like the creatures, drawn lying on the floor tile.
const GLASS = { o: P.void, c: P.boneShade, w: P.bone }

export const ITEM_LOOKS: Record<ItemKind, Look> = {
  potion: {
    sprite: ['...cc...', '...oo...', '..oLLo..', '.oLwRRo.', '.oRRRRo.', '.oRRRDo.', '..oDDo..', '........'],
    colors: { ...GLASS, L: P.wound, R: P.blood, D: '#8a2a3c' },
    tint: P.wound,
    glow: true,
  },
  swift: {
    sprite: ['...cc...', '...oo...', '..oLLo..', '.oLwBBo.', '.oBBBBo.', '.oBBBDo.', '..oDDo..', '........'],
    colors: { ...GLASS, L: P.skyLight, B: P.sky, D: '#2f5f86' },
    tint: P.skyLight,
    glow: true,
  },
  elixir: {
    sprite: ['...cc...', '..occo..', '..oYYo..', '.oYwYYo.', 'oYYYYYYo', 'oYYYYYDo', '.oDDDDo.', '........'],
    colors: { ...GLASS, Y: P.flame, D: P.ember },
    tint: P.flame,
    glow: true,
  },
  gold: {
    sprite: ['........', '........', '........', '...yy...', '..yYYy..', '.yYyyYy.', 'yYYyYYYy', '.dddddd.'],
    colors: { y: P.gold, Y: P.flame, d: P.ember },
    tint: P.gold,
    glow: false,
  },
  whetstone: {
    sprite: ['........', '........', '........', '........', '..sssss.', '.sSSSSs.', 'sSddddsd', '.dddddd.'],
    colors: { s: P.bone, S: P.boneShade, d: P.iron },
    tint: P.bone,
    glow: false,
  },
}

/** An item as it rests on the floor: a slow bob and the odd glint. */
export function drawItem(ctx: CanvasRenderingContext2D, item: Item, x: number, y: number, time: number) {
  const look = ITEM_LOOKS[item.kind]
  const phase = (item.x * 7 + item.y * 13) % 10 // so a room full of loot doesn't bob in sync
  const lift = Math.sin(time * 3 + phase) > 0.3 ? 1 : 0
  drawSprite(ctx, look.sprite, look.colors, x + SPRITE_X, y + SPRITE_Y, false, lift)
  // Every couple of seconds a white pixel winks on the item.
  const t = (time * 0.5 + phase * 0.1) % 1
  if (t < 0.08) {
    ctx.fillStyle = P.bone
    ctx.fillRect(x + SPRITE_X + 2, y + SPRITE_Y + 3 - lift, 1, 1)
  }
}

/** An item's sprite on its own, for the pack in the HUD. */
export function drawIcon(ctx: CanvasRenderingContext2D, kind: ItemKind, x: number, y: number) {
  const { sprite, colors } = ITEM_LOOKS[kind]
  sprite.forEach((row, sy) => {
    for (let sx = 0; sx < row.length; sx++) {
      const color = colors[row[sx]]
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(x + sx, y + sy, 1, 1)
    }
  })
}
