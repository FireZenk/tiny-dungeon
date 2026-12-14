/** Anything that can trade blows: the hero and every monster. */
export interface Fighter {
  hp: number
  readonly maxHp: number
  /** Minimum and maximum damage of a regular hit. */
  readonly damage: readonly [number, number]
  /** Extra chance of dodging, on top of the miss chance everyone shares. */
  readonly evasion: number
}

/** Outcome of one attack. A miss deals no damage. */
export interface Hit {
  damage: number
  crit: boolean
}

const MISS_CHANCE = 0.08
const CRIT_CHANCE = 0.1
const CRIT_FACTOR = 2

/**
 * Resolve one attack and take the damage off the target. A `sneak` attack, on
 * someone who never saw it coming, cannot miss and always crits.
 */
export function strike(rand: () => number, attacker: Fighter, target: Fighter, sneak = false): Hit {
  if (!sneak && rand() < MISS_CHANCE + target.evasion) return { damage: 0, crit: false }
  const [min, max] = attacker.damage
  const crit = sneak || rand() < CRIT_CHANCE
  const damage = (min + Math.floor(rand() * (max - min + 1))) * (crit ? CRIT_FACTOR : 1)
  target.hp = Math.max(0, target.hp - damage)
  return { damage, crit }
}
