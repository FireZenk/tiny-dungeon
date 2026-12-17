import { type Fighter, type Hit, strike } from './combat'
import type { Floor } from './floor'
import { ELIXIR_HP, HEAL_AMOUNT, Inventory, type Item, type ItemKind, ITEMS, SWIFT_TURNS } from './items'
import type { Monster } from './monsters'
import { T } from './tilemap'
import { ACTION_COST, type Actor } from './turns'

export type Intent = { kind: 'move'; dx: number; dy: number } | { kind: 'wait' } | { kind: 'use'; slot: number }

/** What the last resolved action looked like, for the renderer to animate. */
export type HeroEvent =
  | { kind: 'step'; fromX: number; fromY: number }
  | { kind: 'bump'; dx: number; dy: number }
  | { kind: 'attack'; dx: number; dy: number; target: Monster; hit: Hit }
  | { kind: 'wait' }
  /** Walked onto `item`; `taken` is false when the pack had no room for it. */
  | { kind: 'pickup'; item: Item; taken: boolean }
  /** Drank something from the pack; `healed` is the HP it actually restored. */
  | { kind: 'quaff'; item: ItemKind; healed: number }
  /** Stepped onto the stairs down: the next floor awaits. */
  | { kind: 'stairs' }

const REGEN_TURNS = 10 // turns to recover one HP
const BASE_SPEED = 100
const WHETSTONE_DAMAGE = 1 // added to both ends of the damage range

/**
 * The player as a turn-scheduler actor. Input never moves the hero directly:
 * it queues an `Intent`, and the hero only acts when the scheduler hands it
 * the turn — the same path every monster takes.
 */
export class Hero implements Actor, Fighter {
  readonly name = 'hero'
  x: number
  y: number
  speed = BASE_SPEED
  energy = ACTION_COST
  facing: 1 | -1 = 1
  maxHp = 20
  hp = this.maxHp
  damage: [number, number] = [3, 5]
  readonly evasion = 0
  steps = 0
  bumps = 0
  kills = 0
  gold = 0
  /** Actions left at double speed. */
  swift = 0
  readonly pack = new Inventory()

  private regen = 0
  private intent: Intent | null = null
  private events: HeroEvent[] = []
  private floor: Floor

  constructor(floor: Floor, x: number, y: number) {
    this.floor = floor
    this.x = x
    this.y = y
  }

  /**
   * Walk down onto a new floor at `x`,`y`, keeping everything carried. Any
   * half-made plan is dropped, and the hero gets the first move.
   */
  arrive(floor: Floor, x: number, y: number) {
    this.floor = floor
    this.x = x
    this.y = y
    this.intent = null
    this.events = []
    this.energy = ACTION_COST
    return this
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
      return this.spend()
    }

    if (intent.kind === 'use') {
      const kind = this.pack.take(intent.slot)
      if (!kind) return 0 // empty slot: nothing happens, no turn lost
      const hp = this.hp
      this.drink(kind)
      this.events.push({ kind: 'quaff', item: kind, healed: this.hp - hp })
      return this.spend()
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
      return this.spend()
    }
    this.events.push({ kind: 'step', fromX: this.x, fromY: this.y })
    this.x = nx
    this.y = ny
    // Look around right away: monsters acting this same turn rely on it.
    this.floor.vision.look(nx, ny)
    this.steps++
    const item = this.floor.itemAt(nx, ny)
    if (item) this.pickUp(item)
    if (this.floor.map.get(nx, ny) === T.Stairs) this.events.push({ kind: 'stairs' })
    return this.spend()
  }

  /** Stepping onto loot grabs it: coins and whetstones count at once, the rest goes in the pack. */
  private pickUp(item: Item) {
    let taken = true
    if (item.kind === 'gold') this.gold += item.amount
    else if (item.kind === 'whetstone') this.damage = [this.damage[0] + WHETSTONE_DAMAGE, this.damage[1] + WHETSTONE_DAMAGE]
    else taken = ITEMS[item.kind].carried && this.pack.add(item.kind)
    if (taken) this.floor.pickUp(item)
    this.events.push({ kind: 'pickup', item, taken })
  }

  private drink(kind: ItemKind) {
    if (kind === 'potion') this.hp = Math.min(this.maxHp, this.hp + HEAL_AMOUNT)
    else if (kind === 'elixir') {
      this.maxHp += ELIXIR_HP
      this.hp = this.maxHp
    } else if (kind === 'swift') {
      this.swift = SWIFT_TURNS + 1 // this very sip doesn't count
      this.speed = BASE_SPEED * 2
    }
  }

  /** Close out a full action: heal a little and wind down any swiftness. */
  private spend() {
    this.recover()
    if (this.swift > 0 && --this.swift === 0) this.speed = BASE_SPEED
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
