import { mulberry32 } from '../engine/math'
import { center, type Dungeon, type Point } from './bsp'
import { type Danger, danger } from './depth'
import { Vision } from './fov'
import { Hero } from './hero'
import { type Item, rollDrop, spawnItems } from './items'
import { type Monster, spawnMonsters } from './monsters'

/**
 * Everything alive on one dungeon floor. Actors get a reference to it, which is
 * how the hero and the monsters find out about each other.
 */
export class Floor {
  readonly dungeon: Dungeon
  readonly vision: Vision
  readonly hero: Hero
  readonly monsters: Monster[]
  readonly items: Item[]
  /** How deep this floor is, and how nasty that makes it. */
  readonly danger: Danger
  /** Seeded like the dungeon: same seed and same moves, same monster behavior. */
  readonly rand: () => number

  /**
   * `hero` carries over from the floor above (HP, pack, gold and all); without
   * one a fresh hero starts the run here.
   */
  constructor(dungeon: Dungeon, sightRadius: number, depth = 1, hero: Hero | null = null) {
    this.dungeon = dungeon
    this.danger = danger(depth)
    this.rand = mulberry32(dungeon.seed ^ 0x5eed)
    this.vision = new Vision(dungeon.map, sightRadius)
    const { x, y } = dungeon.start
    this.hero = hero ? hero.arrive(this, x, y) : new Hero(this, x, y)
    this.vision.look(this.hero.x, this.hero.y)
    this.monsters = spawnMonsters(this)
    this.items = spawnItems(this)
  }

  get depth() {
    return this.danger.depth
  }

  get map() {
    return this.dungeon.map
  }

  monsterAt(x: number, y: number) {
    return this.monsters.find((m) => m.x === x && m.y === y) ?? null
  }

  itemAt(x: number, y: number) {
    return this.items.find((it) => it.x === x && it.y === y) ?? null
  }

  /** Take a slain monster off the floor, freeing its tile; it may leave loot behind. */
  bury(monster: Monster) {
    const i = this.monsters.indexOf(monster)
    if (i >= 0) this.monsters.splice(i, 1)
    const loot = rollDrop(this.rand, monster.x, monster.y, this.danger.riches)
    if (loot && !this.itemAt(loot.x, loot.y)) this.items.push(loot)
  }

  /** Lift an item off the floor. */
  pickUp(item: Item) {
    const i = this.items.indexOf(item)
    if (i >= 0) this.items.splice(i, 1)
  }

  occupied(x: number, y: number) {
    return (this.hero.x === x && this.hero.y === y) || this.monsterAt(x, y) !== null
  }

  /** Center of a random room: somewhere to wander off to. */
  randomRoom(): Point {
    const { rooms } = this.dungeon
    return center(rooms[Math.floor(this.rand() * rooms.length)])
  }
}
