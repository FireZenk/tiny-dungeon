/** Logical tile types. Visual variants are chosen later by the renderer. */
export const T = {
  Void: 0,
  Floor: 1,
  Wall: 2,
  Door: 3,
  Stairs: 4,
} as const
export type TileType = (typeof T)[keyof typeof T]

const ASCII: Record<string, TileType> = {
  ' ': T.Void,
  '.': T.Floor,
  '#': T.Wall,
  '+': T.Door,
  '>': T.Stairs,
}

export class TileMap {
  readonly w: number
  readonly h: number
  private readonly cells: Uint8Array

  constructor(w: number, h: number) {
    this.w = w
    this.h = h
    this.cells = new Uint8Array(w * h)
  }

  /** Build a map from rows of ASCII art; ragged rows are padded with void. */
  static fromAscii(rows: string[]) {
    const map = new TileMap(Math.max(...rows.map((r) => r.length)), rows.length)
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) map.set(x, y, ASCII[row[x]] ?? T.Void)
    })
    return map
  }

  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h
  }

  get(x: number, y: number): TileType {
    return this.inBounds(x, y) ? (this.cells[y * this.w + x] as TileType) : T.Void
  }

  set(x: number, y: number, t: TileType) {
    if (this.inBounds(x, y)) this.cells[y * this.w + x] = t
  }

  /** Floor-like tiles a creature can stand on. */
  isOpen(x: number, y: number) {
    const t = this.get(x, y)
    return t === T.Floor || t === T.Door || t === T.Stairs
  }
}
