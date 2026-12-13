import { drawText } from '../engine/font'
import { approach, easeOutQuad, lerp } from '../engine/math'
import { PALETTE as P } from '../palette'
import type { Monster, MonsterEvent, MonsterKind } from '../world/monsters'
import { BUMP_TIME, type Colors, drawSprite, lungeOffset, SPRITE_X, SPRITE_Y, STEP_TIME } from './sprites'
import { TILE } from './tileset'

const FADE_TIME = 0.15 // seconds to fade in or out at the edge of sight
const EMOTE_TIME = 0.8

interface Look {
  /** Two idle frames, flipped `fps` times per second. All face right. */
  frames: [string[], string[]]
  fps: number
  colors: Colors
  /** Pixels off the ground while awake. */
  hover: number
}

const LOOKS: Record<MonsterKind, Look> = {
  slime: {
    frames: [
      ['........', '........', '..gggg..', '.gGgggg.', '.ggkgkg.', 'gggggggg', 'gggggggg', '.dddddd.'],
      ['........', '........', '........', '..gggg..', '.gGgggg.', 'gggkgkgg', 'gggggggg', 'dddddddd'],
    ],
    fps: 2,
    colors: { g: P.mossLight, G: '#a9c48a', d: P.moss, k: P.void },
    hover: 0,
  },
  rat: {
    frames: [
      ['........', '........', '.....p..', '..ffffp.', '.ffffkf.', 'tfffffff', 't.ffff..', '.t.f.f..'],
      ['........', '........', '.....p..', '..ffffp.', 't.fffkf.', 'tfffffff', '.tffff..', '..f...f.'],
    ],
    fps: 5,
    colors: { f: '#8a7362', p: '#c98f8a', t: '#c98f8a', k: P.void },
    hover: 0,
  },
  bat: {
    frames: [
      ['m......m', 'mm.mm.mm', 'mmmmmmmm', '.mremre.', '..mmmm..', '...mm...', '........', '........'],
      ['........', '...mm...', '..mmmm..', '.mremre.', 'mmmmmmmm', 'mm.mm.mm', 'm......m', '........'],
    ],
    fps: 9,
    colors: { m: '#6d4f8f', r: P.blood, e: P.flame },
    hover: 3,
  },
  skeleton: {
    frames: [
      ['..bbbb..', '..bkbk..', '..bbbb..', '...BB...', '.bbbbbb.', '.b.BB.b.', '..b..b..', '..b..b..'],
      ['........', '..bbbb..', '..bkbk..', '..bbbb..', '.bbbbbb.', '.b.BB.b.', '..b..b..', '..b..b..'],
    ],
    fps: 2,
    colors: { b: P.bone, B: P.boneShade, k: P.blood },
    hover: 0,
  },
}

type Segment =
  | { kind: 'step'; fromX: number; fromY: number; toX: number; toY: number; time: number }
  | { kind: 'lunge'; dx: number; dy: number; time: number }

/** On-screen side of a monster: plays back what the simulation already decided. */
export class MonsterView {
  readonly monster: Monster
  /** Set once the hero has laid eyes on it. */
  met = false
  private queue: Segment[] = []
  private t = 0
  private x: number
  private y: number
  private prevX: number
  private prevY: number
  private opacity = 0
  private emote: { text: string; color: string; t: number } | null = null

  constructor(monster: Monster) {
    this.monster = monster
    this.x = this.prevX = monster.x * TILE
    this.y = this.prevY = monster.y * TILE
  }

  /** Ground position in map pixels, used to sort sprites back to front. */
  get groundY() {
    return this.y
  }

  /** Queue tweens for one batch of events; fast monsters squeeze in two steps. */
  play(events: MonsterEvent[]) {
    if (!events.length) return
    const { monster } = this
    const steps = events.filter((e) => e.kind === 'step')
    const moves: Segment[] = steps.map((e, i) => {
      const to = steps[i + 1]
      return {
        ...e,
        toX: to ? to.fromX : monster.x,
        toY: to ? to.fromY : monster.y,
        time: STEP_TIME / steps.length,
      }
    })
    for (const e of events) {
      if (e.kind === 'lunge') moves.push({ ...e, time: BUMP_TIME })
      else if (e.kind === 'alert') this.emote = { text: '!', color: P.flame, t: 0 }
      else if (e.kind === 'lost') this.emote = { text: '?', color: P.bone, t: 0 }
    }
    if (moves.length) {
      this.queue = moves
      this.t = 0
    }
  }

  update(dt: number, visible: boolean) {
    this.prevX = this.x
    this.prevY = this.y
    this.opacity = approach(this.opacity, visible ? 1 : 0, dt / FADE_TIME)
    if (this.emote && (this.emote.t += dt / EMOTE_TIME) >= 1) this.emote = null

    this.x = this.monster.x * TILE
    this.y = this.monster.y * TILE
    const s = this.queue[0]
    if (!s) return
    this.t = Math.min(1, this.t + dt / s.time)
    if (s.kind === 'step') {
      const k = easeOutQuad(this.t)
      this.x = lerp(s.fromX, s.toX, k) * TILE
      this.y = lerp(s.fromY, s.toY, k) * TILE
    } else {
      this.x += s.dx * lungeOffset(this.t)
      this.y += s.dy * lungeOffset(this.t)
    }
    if (this.t >= 1) {
      this.queue.shift()
      this.t = 0
    }
  }

  draw(ctx: CanvasRenderingContext2D, camX: number, camY: number, alpha: number, time: number) {
    if (this.opacity === 0) return
    const { monster } = this
    const look = LOOKS[monster.name]
    const asleep = monster.mood === 'asleep'
    const frame = asleep ? 1 : Math.floor(time * look.fps + this.phase) % 2
    const [x, y] = this.screenPos(camX, camY, alpha)
    ctx.globalAlpha = this.opacity
    drawSprite(
      ctx,
      look.frames[frame],
      look.colors,
      x + SPRITE_X,
      y + SPRITE_Y,
      monster.facing < 0,
      asleep ? 0 : look.hover,
    )
    ctx.globalAlpha = 1
  }

  /** Mood markers, drawn above the lighting: "!" spotted, "?" lost, "z" asleep. */
  drawEmote(ctx: CanvasRenderingContext2D, camX: number, camY: number, alpha: number, time: number) {
    if (this.opacity === 0) return
    const [x, y] = this.screenPos(camX, camY, alpha)
    if (this.emote) {
      const { text, color, t } = this.emote
      const pop = Math.round(Math.sin(Math.min(1, t * 4) * Math.PI) * 3) // quick hop, then hold
      ctx.globalAlpha = this.opacity * Math.min(1, (1 - t) * 3)
      drawText(ctx, text, x + 7, y - 3 - pop, P.void)
      drawText(ctx, text, x + 6, y - 4 - pop, color)
    } else if (this.monster.mood === 'asleep') {
      const t = (time * 0.6 + this.phase) % 1
      ctx.globalAlpha = this.opacity * (1 - t) * 0.8
      drawText(ctx, 'Z', x + 10 + Math.round(Math.sin(t * 6)), y + 2 - Math.round(t * 7), P.dim)
    }
    ctx.globalAlpha = 1
  }

  /** Stable per-monster offset so a pack doesn't move in lockstep. */
  private readonly phase = Math.random()

  private screenPos(camX: number, camY: number, alpha: number) {
    return [
      Math.round(lerp(this.prevX, this.x, alpha)) - camX,
      Math.round(lerp(this.prevY, this.y, alpha)) - camY,
    ] as const
  }
}
