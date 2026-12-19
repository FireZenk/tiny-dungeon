/** How far a run got, as shown on the game-over screen and kept as the best. */
export interface RunResult {
  depth: number
  kills: number
  gold: number
  turns: number
}

const BEST_KEY = 'tiny-dungeon:best'

/** One number to rank runs by: every floor is worth a lot, kills and gold a little. */
export function score({ depth, kills, gold }: RunResult) {
  return (depth - 1) * 100 + kills * 10 + gold
}

/** The best run on this browser so far, if any. */
export function loadBest(): RunResult | null {
  try {
    const raw = localStorage.getItem(BEST_KEY)
    const best = raw ? (JSON.parse(raw) as RunResult) : null
    return best && typeof best.depth === 'number' ? best : null
  } catch {
    return null
  }
}

/** Keep `run` if it beats the stored best; true when it did. */
export function submitRun(run: RunResult): boolean {
  const best = loadBest()
  if (best && score(best) >= score(run)) return false
  localStorage.setItem(BEST_KEY, JSON.stringify(run))
  return true
}
