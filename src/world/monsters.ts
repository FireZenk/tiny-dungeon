import type { Point } from './bsp'
import { type Fighter, type Hit, strike } from './combat'
import type { Floor } from './floor'
import { DIRS, stepToward } from './path'
import { T } from './tilemap'
import { ACTION_COST, type Actor } from './turns'

export type MonsterKind = 'slime' | 'rat' | 'bat' | 'skeleton'

interface Species {
  hp: number
  damage: readonly [number, number]
  /** Extra chance of dodging a blow. */
  evasion: number
  /** Energy per tick; the hero has 100. */
  speed: number
  /** Chance to notice the hero from right next to them; fades with distance. */
  alertness: number
  /** Turns spent looking for a hero that slipped out of sight. */
  memory: number
  /** Chance of fluttering off in a random direction instead of closing in. */
  erratic: number
  /** Largest group that spawns together. */
  pack: number
  /** Relative spawn frequency on floor 1. */
  weight: number
  /** Added to `weight` per floor below the first: some things live deeper. */
  deeper: number
}

export const SPECIES: Record<MonsterKind, Species> = {
  slime: { hp: 9, damage: [2, 3], evasion: 0, speed: 50, alertness: 0.6, memory: 4, erratic: 0, pack: 1, weight: 4, deeper: -0.6 },
  rat: { hp: 4, damage: [1, 2], evasion: 0.05, speed: 100, alertness: 0.9, memory: 6, erratic: 0.1, pack: 3, weight: 3, deeper: 0 },
  bat: { hp: 5, damage: [1, 2], evasion: 0.2, speed: 150, alertness: 0.8, memory: 5, erratic: 0.45, pack: 2, weight: 2, deeper: 0.3 },
  skeleton: { hp: 13, damage: [2, 5], evasion: 0, speed: 75, alertness: 0.7, memory: 14, erratic: 0, pack: 1, weight: 2, deeper: 0.8 },
}

/** What a monster just did, for the renderer to animate. */
export type MonsterEvent =
  | { kind: 'step'; fromX: number; fromY: number }
  | { kind: 'lunge'; dx: number; dy: number; hit: Hit }
  | { kind: 'alert' }
  | { kind: 'lost' }

export type Mood = 'asleep' | 'wander' | 'hunt'

/**
 * A monster and its little state machine:
 *
 *   asleep / wander --notices the hero--> hunt --loses the trail--> wander
 *
 * While hunting it heads for where it last *saw* the hero, not for where the
 * hero is, so breaking line of sight (doors!) is a real way to escape.
 */
export class Monster implements Actor, Fighter {
  readonly name: MonsterKind
  readonly species: Species
  x: number
  y: number
  speed: number
  hp: number
  readonly maxHp: number
  readonly damage: readonly [number, number]
  readonly evasion: number
  energy = 0
  facing: 1 | -1 = 1
  mood: Mood

  private readonly floor: Floor
  private goal: Point | null = null
  private patience = 0
  private events: MonsterEvent[] = []

  constructor(floor: Floor, kind: MonsterKind, x: number, y: number, mood: Mood) {
    this.floor = floor
    this.name = kind
    this.species = SPECIES[kind]
    this.speed = this.species.speed
    // Deeper floors breed tougher, harder-hitting versions of the same beasts.
    const { vitality, ferocity } = floor.danger
    this.hp = this.maxHp = Math.round(this.species.hp * vitality)
    this.damage = [this.species.damage[0] + ferocity, this.species.damage[1] + ferocity]
    this.evasion = this.species.evasion
    this.x = x
    this.y = y
    this.mood = mood
  }

  /** Drain animation events produced since the last call. */
  takeEvents() {
    const out = this.events
    this.events = []
    return out
  }

  get dead() {
    return this.hp <= 0
  }

  act(): number {
    if (this.dead) return ACTION_COST // slain earlier this very turn
    // Sight is symmetric, so the hero's own field of view answers "can I see them?".
    const sees = !this.floor.hero.dead && this.floor.vision.sees(this.x, this.y)
    if (this.mood === 'hunt') this.hunt(sees)
    else if (sees && this.notices()) this.alert() // startled: noticing takes the turn
    else if (this.mood === 'wander') this.wander()
    return ACTION_COST
  }

  /** Lock onto the hero, wherever they are right now. */
  alert() {
    if (this.mood !== 'hunt') this.events.push({ kind: 'alert' })
    this.mood = 'hunt'
    this.goal = { x: this.floor.hero.x, y: this.floor.hero.y }
    this.patience = this.species.memory
    this.face(this.goal.x - this.x)
  }

  /** Relocate one tile, leaving a trail for the renderer. */
  private moveTo(x: number, y: number) {
    this.events.push({ kind: 'step', fromX: this.x, fromY: this.y })
    this.face(x - this.x)
    this.x = x
    this.y = y
  }

  private hunt(sees: boolean) {
    const { hero } = this.floor
    if (sees) this.alert()
    else if (this.patience-- <= 0) {
      this.mood = 'wander'
      this.goal = null
      this.events.push({ kind: 'lost' })
      return
    }

    if (this.floor.rand() < this.species.erratic) {
      this.stumble()
      return
    }
    const dx = hero.x - this.x
    const dy = hero.y - this.y
    if (sees && Math.abs(dx) + Math.abs(dy) === 1) {
      this.events.push({ kind: 'lunge', dx, dy, hit: strike(this.floor.rand, this, hero) })
      return
    }
    // Trail gone cold: poke around until patience runs out.
    if (!this.advance()) this.stumble()
  }

  private wander() {
    if (!this.goal || (this.goal.x === this.x && this.goal.y === this.y)) this.goal = this.floor.randomRoom()
    if (!this.advance()) this.goal = null // arrived or stuck: pick another room next turn
  }

  private notices() {
    const { hero, vision, rand } = this.floor
    const distance = Math.hypot(hero.x - this.x, hero.y - this.y)
    const chance = this.species.alertness * (1 - (distance - 1) / (vision.radius + 1))
    return rand() < (this.mood === 'asleep' ? chance * 0.5 : chance)
  }

  /** One step toward the goal. False when there is nowhere useful to go. */
  private advance() {
    const { floor, goal } = this
    const next = goal && stepToward(floor.map, this, goal, (x, y) => floor.occupied(x, y))
    if (next) this.moveTo(next.x, next.y)
    return next !== null
  }

  /** One step in a random free direction, if there is any. */
  private stumble() {
    const { floor } = this
    const free = DIRS.map(([dx, dy]) => ({ x: this.x + dx, y: this.y + dy })).filter(
      (p) => floor.map.isOpen(p.x, p.y) && !floor.occupied(p.x, p.y),
    )
    if (!free.length) return
    const p = free[Math.floor(floor.rand() * free.length)]
    this.moveTo(p.x, p.y)
  }

  private face(dx: number) {
    if (dx) this.facing = dx < 0 ? -1 : 1
  }
}

const SAFE_RADIUS = 9 // no monsters this close to the stairs you arrive by

/**
 * Populate a floor: most rooms get one group, each of a single species. The
 * deeper the floor, the fewer empty rooms, light sleepers and lone monsters.
 */
export function spawnMonsters(floor: Floor): Monster[] {
  const { map, rand, hero } = floor
  const { rooms } = floor.dungeon
  const { emptyRoom, sleeping, crowd, depth } = floor.danger
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1))
  const out: Monster[] = []

  for (const room of rooms) {
    if (rand() < emptyRoom) continue
    const kind = pickKind(rand, depth)
    const mood: Mood = rand() < sleeping ? 'asleep' : 'wander'
    const size = int(1, SPECIES[kind].pack + crowd)
    for (let i = 0; i < size; i++) {
      const x = int(room.x, room.x + room.w - 1)
      const y = int(room.y, room.y + room.h - 1)
      const tooClose = Math.hypot(x - hero.x, y - hero.y) < SAFE_RADIUS
      if (tooClose || map.get(x, y) !== T.Floor || out.some((m) => m.x === x && m.y === y)) continue
      out.push(new Monster(floor, kind, x, y, mood))
    }
  }
  return out
}

/** Relative chance of meeting `kind` on floor `depth`. */
function spawnWeight(kind: MonsterKind, depth: number) {
  const { weight, deeper } = SPECIES[kind]
  return depth <= 1 ? weight : Math.max(0.5, weight + deeper * (depth - 1))
}

function pickKind(rand: () => number, depth: number): MonsterKind {
  const kinds = Object.keys(SPECIES) as MonsterKind[]
  let roll = rand() * kinds.reduce((sum, k) => sum + spawnWeight(k, depth), 0)
  return kinds.find((k) => (roll -= spawnWeight(k, depth)) < 0) ?? kinds[0]
}
