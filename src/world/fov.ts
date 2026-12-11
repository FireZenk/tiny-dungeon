import { T, type TileMap } from './tilemap'

/** Solid rock, the void behind it and closed doors stop a line of sight. */
export function blocksSight(map: TileMap, x: number, y: number) {
  const t = map.get(x, y)
  return t === T.Wall || t === T.Void || t === T.Door
}

// Quadrant transforms: (depth, col) -> (dx, dy) as [depthX, colX, depthY, colY].
const QUADRANTS = [
  [0, 1, -1, 0], // north
  [0, 1, 1, 0], // south
  [1, 0, 0, 1], // east
  [-1, 0, 0, 1], // west
]
const EPS = 1e-9 // slopes are plain floats; absorb rounding on exact tile edges

/**
 * Symmetric shadowcasting. The view is split into four 90° quadrants, each
 * scanned row by row moving away from the viewer. A row is bounded by two
 * slopes; walls found in it narrow the slopes of the next row, or split it in
 * two, so everything in their shadow is never visited at all.
 *
 * Open tiles only count as seen when their *center* is inside the slopes,
 * which makes sight symmetric: if A sees B, B sees A (no unfair ambushes).
 *
 * The origin never blocks its own view, so standing in a doorway sees both sides.
 */
export function castFov(
  map: TileMap,
  ox: number,
  oy: number,
  radius: number,
  reveal: (x: number, y: number) => void,
) {
  reveal(ox, oy)
  const maxDist2 = (radius + 0.5) ** 2 // the half tile rounds off the circle's poles

  for (const [dxx, dxy, dyx, dyy] of QUADRANTS) {
    const scan = (depth: number, start: number, end: number) => {
      if (depth > radius) return
      const minCol = Math.floor(depth * start + 0.5 + EPS) // round half up
      const maxCol = Math.ceil(depth * end - 0.5 - EPS) // round half down
      let prevWall: boolean | null = null

      for (let col = minCol; col <= maxCol; col++) {
        const x = ox + depth * dxx + col * dxy
        const y = oy + depth * dyx + col * dyy
        const wall = blocksSight(map, x, y)
        const centered = col >= depth * start - EPS && col <= depth * end + EPS
        if ((wall || centered) && depth * depth + col * col <= maxDist2 && map.inBounds(x, y)) reveal(x, y)

        const edge = (2 * col - 1) / (2 * depth) // slope of this tile's near side
        if (prevWall === true && !wall) start = edge
        if (prevWall === false && wall) scan(depth + 1, start, edge)
        prevWall = wall
      }
      if (prevWall === false) scan(depth + 1, start, end)
    }
    scan(1, -1, 1)
  }
}

/** What the hero sees right now, and everything seen so far on this floor. */
export class Vision {
  readonly map: TileMap
  readonly radius: number
  private readonly visible: Uint8Array
  private readonly explored: Uint8Array
  private readonly openTotal: number
  private openSeen = 0

  constructor(map: TileMap, radius: number) {
    this.map = map
    this.radius = radius
    this.visible = new Uint8Array(map.w * map.h)
    this.explored = new Uint8Array(map.w * map.h)
    let open = 0
    for (let y = 0; y < map.h; y++) {
      for (let x = 0; x < map.w; x++) if (map.isOpen(x, y)) open++
    }
    this.openTotal = open
  }

  /** Recompute the field of view from a new vantage point. */
  look(x: number, y: number) {
    this.visible.fill(0)
    castFov(this.map, x, y, this.radius, (vx, vy) => {
      const i = vy * this.map.w + vx
      this.visible[i] = 1
      if (this.explored[i]) return
      this.explored[i] = 1
      if (this.map.isOpen(vx, vy)) this.openSeen++
    })
  }

  sees(x: number, y: number) {
    return this.map.inBounds(x, y) && this.visible[y * this.map.w + x] === 1
  }

  knows(x: number, y: number) {
    return this.map.inBounds(x, y) && this.explored[y * this.map.w + x] === 1
  }

  /** Share of the floor's walkable tiles seen so far, 0..1. */
  get progress() {
    return this.openTotal ? this.openSeen / this.openTotal : 0
  }
}
