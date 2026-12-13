import type { Floor } from './floor'
import { ACTION_COST, type Actor } from './turns'

export type Intent = { kind: 'move'; dx: number; dy: number } | { kind: 'wait' }

/** What the last resolved action looked like, for the renderer to animate. */
export type HeroEvent =
  | { kind: 'step'; fromX: number; fromY: number }
  | { kind: 'bump'; dx: number; dy: number }
  | { kind: 'wait' }

/**
 * The player as a turn-scheduler actor. Input never moves the hero directly:
 * it queues an `Intent`, and the hero only acts when the scheduler hands it
 * the turn — the same path every monster takes.
 */
export class Hero implements Actor {
  readonly name = 'hero'
  x: number
  y: number
  speed = 100
  energy = ACTION_COST
  facing: 1 | -1 = 1
  steps = 0
  bumps = 0

  private intent: Intent | null = null
  private events: HeroEvent[] = []
  private readonly floor: Floor

  constructor(floor: Floor, x: number, y: number) {
    this.floor = floor
    this.x = x
    this.y = y
  }

  /** Queue the next action; ignored while one is already pending. */
  plan(intent: Intent) {
    this.intent ??= intent
  }

  get hasPlan() {
    return this.intent !== null
  }

  /** Drain animation events produced since the last call. */
  takeEvents() {
    const out = this.events
    this.events = []
    return out
  }

  act(): number | null {
    const intent = this.intent
    if (!intent) return null
    this.intent = null

    if (intent.kind === 'wait') {
      this.events.push({ kind: 'wait' })
      return ACTION_COST
    }

    const { dx, dy } = intent
    if (dx) this.facing = dx < 0 ? -1 : 1
    const nx = this.x + dx
    const ny = this.y + dy
    if (!this.floor.map.isOpen(nx, ny)) {
      // Walking into a wall is free: no turn wasted on a misclick.
      this.bumps++
      this.events.push({ kind: 'bump', dx, dy })
      return 0
    }
    // No weapons yet: squeeze past whatever is in the way by trading places,
    // so nothing can ever cork a corridor. It will not go unnoticed, though.
    const other = this.floor.monsterAt(nx, ny)
    other?.moveTo(this.x, this.y)
    this.events.push({ kind: 'step', fromX: this.x, fromY: this.y })
    this.x = nx
    this.y = ny
    // Look around right away: monsters acting this same turn rely on it.
    this.floor.vision.look(nx, ny)
    other?.alert()
    this.steps++
    return ACTION_COST
  }
}
