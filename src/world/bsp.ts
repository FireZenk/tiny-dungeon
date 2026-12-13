import { mulberry32 } from '../engine/math'
import { T, TileMap } from './tilemap'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Point {
  x: number
  y: number
}

/** A generated floor: the tile grid plus the metadata gameplay needs. */
export interface Dungeon {
  seed: number
  map: TileMap
  rooms: Rect[]
  /** Every BSP leaf, kept around so the minimap can show the partition. */
  leaves: Rect[]
  start: Point
  stairs: Point
}

export interface BspOptions {
  w: number
  h: number
  /** Smallest leaf side; a leaf is only split if both halves stay this big. */
  minLeaf: number
  /** Smallest room side (floor tiles, walls not included). */
  minRoom: number
  /** Chance of one extra corridor per room, which turns the tree into loops. */
  loopChance: number
}

const DEFAULTS: BspOptions = { w: 64, h: 44, minLeaf: 10, minRoom: 4, loopChance: 0.12 }

interface Node {
  rect: Rect
  left?: Node
  right?: Node
  room?: Rect
}

/**
 * Binary space partitioning dungeon generator:
 *
 * 1. Recursively split the map into two leaves, preferring to cut across the
 *    longer side so leaves stay roughly square.
 * 2. Drop a randomly sized room inside every leaf (with a 1-tile margin so
 *    walls never touch the leaf edge).
 * 3. Walk back up the tree, joining the closest pair of rooms between each
 *    pair of siblings with an L-shaped corridor: every room is reachable.
 * 4. Sprinkle a few extra corridors for loops, wrap the floor in walls, hang
 *    doors where corridors pierce a room wall and put the stairs in the room
 *    farthest (by walking distance) from the start.
 *
 * The same seed always yields the same dungeon.
 */
export function generateDungeon(seed: number, opts: Partial<BspOptions> = {}): Dungeon {
  const o = { ...DEFAULTS, ...opts }
  const rand = mulberry32(seed)
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1))

  const map = new TileMap(o.w, o.h)
  const corridor = new Uint8Array(o.w * o.h)

  // ── 1. Partition ──────────────────────────────────────────────────────────
  const root: Node = { rect: { x: 0, y: 0, w: o.w, h: o.h } }
  const split = (node: Node) => {
    const { x, y, w, h } = node.rect
    // Cut across the long side when it's clearly longer, otherwise flip a coin.
    const horizontal = w / h >= 1.25 ? false : h / w >= 1.25 ? true : rand() < 0.5
    const span = horizontal ? h : w
    if (span < o.minLeaf * 2) return
    const cut = int(o.minLeaf, span - o.minLeaf)
    node.left = { rect: horizontal ? { x, y, w, h: cut } : { x, y, w: cut, h } }
    node.right = {
      rect: horizontal ? { x, y: y + cut, w, h: h - cut } : { x: x + cut, y, w: w - cut, h },
    }
    split(node.left)
    split(node.right)
  }
  split(root)

  // ── 2. Rooms ──────────────────────────────────────────────────────────────
  const leaves: Rect[] = []
  const rooms: Rect[] = []
  const placeRooms = (node: Node) => {
    if (node.left && node.right) {
      placeRooms(node.left)
      placeRooms(node.right)
      return
    }
    const { x, y, w, h } = node.rect
    leaves.push(node.rect)
    // Leaf interior minus a 1-tile wall ring on every side.
    const rw = int(o.minRoom, Math.max(o.minRoom, w - 2))
    const rh = int(o.minRoom, Math.max(o.minRoom, Math.min(h - 2, Math.ceil(rw * 1.1))))
    const room = { x: x + int(1, w - rw - 1), y: y + int(1, h - rh - 1), w: rw, h: rh }
    node.room = room
    rooms.push(room)
    for (let ry = room.y; ry < room.y + room.h; ry++) {
      for (let rx = room.x; rx < room.x + room.w; rx++) map.set(rx, ry, T.Floor)
    }
  }
  placeRooms(root)

  // ── 3. Corridors ──────────────────────────────────────────────────────────
  const carve = (x: number, y: number) => {
    if (map.get(x, y) === T.Floor) return
    map.set(x, y, T.Floor)
    corridor[y * o.w + x] = 1
  }
  const connect = (a: Rect, b: Rect) => {
    const p = randomInside(a, int)
    const q = randomInside(b, int)
    const horizontalFirst = rand() < 0.5
    const cx = horizontalFirst ? q.x : p.x
    const cy = horizontalFirst ? p.y : q.y
    for (const [from, to] of [
      [p, { x: cx, y: cy }],
      [{ x: cx, y: cy }, q],
    ]) {
      const sx = Math.sign(to.x - from.x)
      const sy = Math.sign(to.y - from.y)
      let { x, y } = from
      carve(x, y)
      while (x !== to.x || y !== to.y) {
        x += sx
        y += sy
        carve(x, y)
      }
    }
  }
  const roomsUnder = (node: Node): Rect[] =>
    node.room ? [node.room] : [...roomsUnder(node.left!), ...roomsUnder(node.right!)]
  const link = (node: Node) => {
    if (!node.left || !node.right) return
    link(node.left)
    link(node.right)
    const [a, b] = closestPair(roomsUnder(node.left), roomsUnder(node.right))
    connect(a, b)
  }
  link(root)

  // ── 4. Loops ──────────────────────────────────────────────────────────────
  for (const room of rooms) {
    if (rand() >= o.loopChance) continue
    const others = rooms
      .filter((r) => r !== room)
      .sort((a, b) => dist2(center(a), center(room)) - dist2(center(b), center(room)))
    // Second-nearest neighbour: the nearest is usually already linked.
    const target = others[Math.min(1, others.length - 1)]
    if (target) connect(room, target)
  }

  // ── 5. Walls ──────────────────────────────────────────────────────────────
  for (let y = 0; y < o.h; y++) {
    for (let x = 0; x < o.w; x++) {
      if (map.get(x, y) !== T.Void) continue
      if (neighbours8(x, y).some(([nx, ny]) => map.get(nx, ny) === T.Floor)) map.set(x, y, T.Wall)
    }
  }
  // Keep the outermost ring solid so nothing walkable touches the map edge.
  for (let x = 0; x < o.w; x++) {
    sealEdge(map, x, 0)
    sealEdge(map, x, o.h - 1)
  }
  for (let y = 0; y < o.h; y++) {
    sealEdge(map, 0, y)
    sealEdge(map, o.w - 1, y)
  }

  // ── 6. Doors ──────────────────────────────────────────────────────────────
  // A corridor tile sitting on a room's wall ring, flanked by walls on both
  // sides, is a doorway. Most become doors, the rest stay open archways.
  for (const room of rooms) {
    for (const [x, y, axis] of wallRing(room)) {
      if (!corridor[y * o.w + x] || map.get(x, y) !== T.Floor) continue
      const flanked =
        axis === 'h'
          ? map.get(x - 1, y) === T.Wall && map.get(x + 1, y) === T.Wall
          : map.get(x, y - 1) === T.Wall && map.get(x, y + 1) === T.Wall
      if (flanked && rand() < 0.75) map.set(x, y, T.Door)
    }
  }

  // ── 7. Start and stairs ───────────────────────────────────────────────────
  const startRoom = rooms[int(0, rooms.length - 1)]
  const start = center(startRoom)
  const distance = floodDistance(map, start)
  let stairsRoom = startRoom
  let best = -1
  for (const room of rooms) {
    const d = distance[center(room).y * o.w + center(room).x]
    if (d > best) {
      best = d
      stairsRoom = room
    }
  }
  const stairs = center(stairsRoom)
  map.set(stairs.x, stairs.y, T.Stairs)

  return { seed, map, rooms, leaves, start, stairs }
}

/** A fresh random seed for "new dungeon" (not cryptographic, just varied). */
export function randomSeed() {
  return Math.floor(Math.random() * 0xffffffff) >>> 0
}

export function center(r: Rect): Point {
  return { x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) }
}

function randomInside(r: Rect, int: (min: number, max: number) => number): Point {
  return { x: int(r.x + 1, r.x + r.w - 2), y: int(r.y + 1, r.y + r.h - 2) }
}

function dist2(a: Point, b: Point) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2
}

function closestPair(as: Rect[], bs: Rect[]): [Rect, Rect] {
  let pair: [Rect, Rect] = [as[0], bs[0]]
  let best = Infinity
  for (const a of as) {
    for (const b of bs) {
      const d = dist2(center(a), center(b))
      if (d < best) {
        best = d
        pair = [a, b]
      }
    }
  }
  return pair
}

function neighbours8(x: number, y: number) {
  const out: [number, number][] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) if (dx || dy) out.push([x + dx, y + dy])
  }
  return out
}

function sealEdge(map: TileMap, x: number, y: number) {
  if (map.get(x, y) !== T.Void) map.set(x, y, T.Wall)
}

/**
 * Non-corner cells of the ring just outside a room. `axis` says which way
 * the wall runs there: 'h' for top/bottom walls, 'v' for left/right walls.
 */
function wallRing(r: Rect): [number, number, 'h' | 'v'][] {
  const out: [number, number, 'h' | 'v'][] = []
  for (let x = r.x; x < r.x + r.w; x++) out.push([x, r.y - 1, 'h'], [x, r.y + r.h, 'h'])
  for (let y = r.y; y < r.y + r.h; y++) out.push([r.x - 1, y, 'v'], [r.x + r.w, y, 'v'])
  return out
}

/**
 * Breadth-first walking distance from `from` to every open tile (-1 = unreachable).
 * Tiles reported by `blocked` count as walls.
 */
export function floodDistance(map: TileMap, from: Point, blocked?: (x: number, y: number) => boolean) {
  const dist = new Int32Array(map.w * map.h).fill(-1)
  const queue = [from.y * map.w + from.x]
  dist[queue[0]] = 0
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]
    const x = i % map.w
    const y = Math.floor(i / map.w)
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      const j = ny * map.w + nx
      if (map.isOpen(nx, ny) && dist[j] < 0 && !blocked?.(nx, ny)) {
        dist[j] = dist[i] + 1
        queue.push(j)
      }
    }
  }
  return dist
}
