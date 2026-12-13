import { floodDistance, type Point } from './bsp'
import type { TileMap } from './tilemap'

export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

const MAX_DETOUR = 8 // extra tiles worth walking to get around a crowd

/**
 * Next tile on the shortest walk from `from` to `to`, or `null` to stay put.
 *
 * Flooding outward from the target gives every tile its distance to it, so
 * chasing is just rolling downhill. The flood first treats other creatures as
 * walls, which makes packs fan out and surround; if that way around is too long
 * (a one-tile corridor, say) it falls back to queueing up behind them.
 */
export function stepToward(
  map: TileMap,
  from: Point,
  to: Point,
  occupied: (x: number, y: number) => boolean,
): Point | null {
  const at = (p: Point) => p.y * map.w + p.x
  const direct = floodDistance(map, to)
  if (direct[at(from)] <= 0) return null // already there, or no way to get there

  const downhill = (dist: Int32Array) => {
    let best: Point | null = null
    let bestScore = Infinity
    for (const [dx, dy] of DIRS) {
      const p = { x: from.x + dx, y: from.y + dy }
      if (!map.isOpen(p.x, p.y) || dist[at(p)] < 0 || occupied(p.x, p.y)) continue
      // On ties close the longer axis first: reads as a natural diagonal approach.
      const score = dist[at(p)] + Math.max(Math.abs(to.x - p.x), Math.abs(to.y - p.y)) / 1000
      if (score < bestScore) {
        best = p
        bestScore = score
      }
    }
    return best
  }

  const around = floodDistance(map, to, occupied)
  const detour = downhill(around)
  if (detour && around[at(detour)] < direct[at(from)] + MAX_DETOUR) return detour

  const queue = downhill(direct)
  return queue && direct[at(queue)] < direct[at(from)] ? queue : null
}
