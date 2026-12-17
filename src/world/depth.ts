import { hash } from '../engine/math'

/**
 * How dangerous a floor is. Floor 1 is the gentle one (and exactly the dungeon
 * the game had before it had floors); every flight of stairs turns the dials a
 * little further: tougher, hungrier, more crowded monsters, bigger floors and
 * fatter purses.
 */
export interface Danger {
  depth: number
  /** Multiplier on every monster's HP. */
  vitality: number
  /** Added to both ends of every monster's damage range. */
  ferocity: number
  /** Chance a room is left without monsters. */
  emptyRoom: number
  /** Chance a group is found asleep. */
  sleeping: number
  /** Extra members a group may have on top of its species' pack size. */
  crowd: number
  /** Multiplier on gold found or dropped. */
  riches: number
  /** Map size in tiles. */
  w: number
  h: number
}

export function danger(depth: number): Danger {
  const d = Math.max(0, depth - 1)
  return {
    depth,
    vitality: 1 + 0.2 * d,
    ferocity: Math.floor(d / 2),
    emptyRoom: Math.max(0.05, 0.2 - 0.03 * d),
    sleeping: Math.max(0.25, 0.6 - 0.07 * d),
    crowd: Math.floor(d / 3),
    riches: 1 + 0.25 * d,
    w: Math.min(80, 64 + 4 * d),
    h: Math.min(54, 44 + 3 * d),
  }
}

/**
 * Every floor of a run is generated from the run's seed, so one shared seed
 * replays the whole descent. Floor 1 uses the run seed as is.
 */
export function floorSeed(runSeed: number, depth: number) {
  return depth <= 1 ? runSeed : (hash(runSeed, depth * 7919) ^ runSeed) >>> 0
}

const NAMES = ['THE CELLARS', 'THE OSSUARY', 'THE DROWNED HALLS', 'THE GNAWED DEEPS', 'THE BONE VAULTS', 'THE ROOTS OF THE WORLD']

/** A name for the stretch of dungeon you just walked down into. */
export function floorName(depth: number) {
  return NAMES[depth - 1] ?? 'DEEPER STILL'
}
