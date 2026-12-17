import type { Floor } from './floor'
import { T } from './tilemap'

export type ItemKind = 'potion' | 'swift' | 'elixir' | 'gold' | 'whetstone'

interface ItemInfo {
  /** Shown in messages and the inventory. */
  name: string
  /** Kept in the pack and used later; otherwise it takes effect on pickup. */
  carried: boolean
  /** Relative frequency on the floor and in monster drops. */
  weight: number
  drop: number
}

export const ITEMS: Record<ItemKind, ItemInfo> = {
  potion: { name: 'healing potion', carried: true, weight: 5, drop: 4 },
  swift: { name: 'swiftness potion', carried: true, weight: 2, drop: 1 },
  elixir: { name: 'elixir of vigor', carried: true, weight: 1, drop: 0 },
  gold: { name: 'gold', carried: false, weight: 6, drop: 5 },
  whetstone: { name: 'whetstone', carried: false, weight: 1, drop: 0 },
}

export const HEAL_AMOUNT = 8
export const SWIFT_TURNS = 20 // hero actions spent at double speed
export const ELIXIR_HP = 4 // max HP gained, on top of a full heal

/** Something lying on the floor. `amount` only matters for gold. */
export interface Item {
  kind: ItemKind
  x: number
  y: number
  amount: number
}

export const PACK_SLOTS = 6
export const STACK_MAX = 9

export interface Slot {
  kind: ItemKind
  count: number
}

/** The hero's pack: a few slots, each a stack of one kind of item. */
export class Inventory {
  readonly slots: Slot[] = []

  /** Stow one item. False when there is no room for it. */
  add(kind: ItemKind) {
    const stack = this.slots.find((s) => s.kind === kind && s.count < STACK_MAX)
    if (stack) stack.count++
    else if (this.slots.length < PACK_SLOTS) this.slots.push({ kind, count: 1 })
    else return false
    return true
  }

  /** Take one item out of `slot`, closing the gap when the stack runs out. */
  take(slot: number): ItemKind | null {
    const s = this.slots[slot]
    if (!s) return null
    if (--s.count === 0) this.slots.splice(slot, 1)
    return s.kind
  }
}

const ITEM_ROOM = 0.55 // chance a room has something lying around
const SECOND_ITEM = 0.2

/** Scatter loot over the rooms, never on the stairs or where the hero starts. */
export function spawnItems(floor: Floor): Item[] {
  const { map, rand, hero } = floor
  const { rooms } = floor.dungeon
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1))
  const out: Item[] = []

  for (const room of rooms) {
    if (rand() >= ITEM_ROOM) continue
    const count = rand() < SECOND_ITEM ? 2 : 1
    for (let i = 0; i < count; i++) {
      const x = int(room.x, room.x + room.w - 1)
      const y = int(room.y, room.y + room.h - 1)
      if (map.get(x, y) !== T.Floor || (x === hero.x && y === hero.y) || out.some((it) => it.x === x && it.y === y))
        continue
      out.push(makeItem(pick(rand, 'weight'), x, y, rand, floor.danger.riches))
    }
  }
  return out
}

const DROP_CHANCE = 0.3

/** What a slain monster leaves behind, if anything. */
export function rollDrop(rand: () => number, x: number, y: number, riches = 1): Item | null {
  return rand() < DROP_CHANCE ? makeItem(pick(rand, 'drop'), x, y, rand, riches) : null
}

/** Gold piles grow with `riches`, so deeper floors pay better. */
function makeItem(kind: ItemKind, x: number, y: number, rand: () => number, riches: number): Item {
  return { kind, x, y, amount: kind === 'gold' ? Math.round((3 + Math.floor(rand() * 10)) * riches) : 1 }
}

function pick(rand: () => number, by: 'weight' | 'drop'): ItemKind {
  const kinds = Object.keys(ITEMS) as ItemKind[]
  let roll = rand() * kinds.reduce((sum, k) => sum + ITEMS[k][by], 0)
  return kinds.find((k) => (roll -= ITEMS[k][by]) < 0) ?? 'gold'
}
