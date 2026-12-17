/**
 * Energy-based turn scheduler. Every world tick each actor gains `speed`
 * energy; whoever reaches `ACTION_COST` gets to act and pays for it. Speed 100
 * acts once per tick, 50 every other tick, 200 twice — so fast and slow
 * monsters fall out of the same rule with no special cases.
 */
export const ACTION_COST = 100

export interface Actor {
  readonly name: string
  x: number
  y: number
  speed: number
  energy: number
  /**
   * Decide and perform one action. Returns its energy cost, or `null` when the
   * actor is still waiting for a decision (the player between key presses):
   * the scheduler then stops and resumes from the same actor next frame.
   */
  act(): number | null
}

const MAX_STEPS = 1000 // safety valve: never spin forever inside one frame

export class TurnScheduler {
  /** World ticks elapsed — the "turn" shown in the HUD. */
  tick = 0
  private actors: Actor[] = []
  private index = 0

  add(actor: Actor) {
    this.actors.push(actor)
  }

  remove(actor: Actor) {
    const i = this.actors.indexOf(actor)
    if (i < 0) return
    this.actors.splice(i, 1)
    if (i < this.index) this.index--
  }

  /** Drop every actor. The turn count survives unless `resetTick` (a whole new run). */
  clear(resetTick = true) {
    this.actors = []
    this.index = 0
    if (resetTick) this.tick = 0
  }

  /**
   * Run actors in order until someone needs input. Returns how many actions
   * resolved this call, so callers can react (camera, sounds, AI later).
   */
  process() {
    let resolved = 0
    for (let step = 0; step < MAX_STEPS && this.actors.length; step++) {
      if (this.index >= this.actors.length) {
        this.index = 0
        this.tick++
        for (const a of this.actors) a.energy += a.speed
      }
      const actor = this.actors[this.index]
      if (actor.energy < ACTION_COST) {
        this.index++
        continue
      }
      const cost = actor.act()
      if (cost === null) break
      actor.energy -= cost
      resolved++
      // Zero-cost actions (bumping a wall) let the same actor go again.
      if (actor.energy < ACTION_COST) this.index++
    }
    return resolved
  }
}
