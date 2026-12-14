import { type Fighter, type Hit, strike } from './combat'
import type { Floor } from './floor'
import type { Monster } from './monsters'
import { ACTION_COST, type Actor } from './turns'

export type Intent = { kind: 'move'; dx: number; dy: number } | { kind: 'wait' }

/** What the last resolved action looked like, for the renderer to animate. */
export type HeroEvent =
  | { kind: 'step'; fromX: number; fromY: number }
  | { kind: 'bump'; dx: number; dy: number }
  | { kind: 'attack'; dx: number; dy: number; target: Monster; hit: Hit }
  | { kind: 'wait' }

const REGEN_TURNS = 10 // turns to recover one HP

/**
 * The player as a turn-scheduler actor. Input never moves the hero directly:
 * it queues an `Intent`, and the hero only acts when the scheduler hands it
 * the turn — the same path every monster takes.
 */
export class Hero implements Actor, Fighter {
  readonly name = 'hero'
  x: number
  y: number
  speed = 100
  energy = ACTION_COST
  facing: 1 | -1 = 1
  readonly maxHp = 20
  hp = this.maxHp
  readonly damage = [3, 5] as const
  readonly evasion = 0
  steps = 0
  bumps = 0
  kills = 0

  private regen = 0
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

  get dead() {
    return this.hp <= 0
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
    // The dead make no decisions, so the world stops right here for good.
    if (!intent || this.dead) return null
    this.intent = null

    if (intent.kind === 'wait') {
      this.events.push({ kind: 'wait' })
      this.recover()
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
    const target = this.floor.monsterAt(nx, ny)
    if (target) {
      const hit = strike(this.floor.rand, this, target, target.mood === 'asleep')
      this.events.push({ kind: 'attack', dx, dy, target, hit })
      if (target.dead) {
        this.floor.bury(target)
        this.kills++
      } else {
        target.alert() // hit or miss, that got its attention
      }
      this.recover()
      return ACTION_COST
    }
    this.events.push({ kind: 'step', fromX: this.x, fromY: this.y })
    this.x = nx
    this.y = ny
    // Look around right away: monsters acting this same turn rely on it.
    this.floor.vision.look(nx, ny)
    this.steps++
    this.recover()
    return ACTION_COST
  }

  /** Wounds close slowly, one turn at a time. */
  private recover() {
    if (this.hp >= this.maxHp) this.regen = 0
    else if (++this.regen >= REGEN_TURNS) {
      this.regen = 0
      this.hp++
    }
  }
}
