export interface SpatialPoint {
  readonly x: number
  readonly y: number
}

const GRID_SPAN = 64
const GRID_HALF = 32
const GRID_CELLS = GRID_SPAN * GRID_SPAN

export class SpatialIndex<T extends SpatialPoint> {
  private readonly grid: (T[] | undefined)[] = new Array(GRID_CELLS)
  private readonly dirtyGridSlots: number[] = []
  private readonly overflow = new Map<number, T[]>()
  private readonly activeBuckets: T[][] = []
  private readonly bucketPool: T[][] = []
  private invCellSize = 1

  rebuild(items: readonly T[], cellSize: number): void {
    const dirty = this.dirtyGridSlots
    for (let i = 0; i < dirty.length; i += 1) {
      this.grid[dirty[i]] = undefined
    }
    dirty.length = 0
    if (this.overflow.size > 0) this.overflow.clear()
    const active = this.activeBuckets
    const pool = this.bucketPool
    for (let i = 0; i < active.length; i += 1) {
      const bucket = active[i]
      bucket.length = 0
      pool.push(bucket)
    }
    active.length = 0

    const inv = 1 / (cellSize > 1 ? cellSize : 1)
    this.invCellSize = inv
    const grid = this.grid
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      const cx = Math.floor(item.x * inv)
      const cy = Math.floor(item.y * inv)
      const gx = cx + GRID_HALF
      const gy = cy + GRID_HALF
      if ((gx | gy) >= 0 && gx < GRID_SPAN && gy < GRID_SPAN) {
        const slot = (gx << 6) | gy
        let bucket = grid[slot]
        if (bucket === undefined) {
          bucket = pool.pop() ?? []
          grid[slot] = bucket
          dirty.push(slot)
          active.push(bucket)
        }
        bucket.push(item)
      } else {
        const key = (cx + 32768) * 65536 + cy + 32768
        let bucket = this.overflow.get(key)
        if (bucket === undefined) {
          bucket = pool.pop() ?? []
          this.overflow.set(key, bucket)
          active.push(bucket)
        }
        bucket.push(item)
      }
    }
  }

  queryInto(point: SpatialPoint, radius: number, output: T[]): readonly T[] {
    output.length = 0
    const inv = this.invCellSize
    const minimumX = Math.floor((point.x - radius) * inv)
    const maximumX = Math.floor((point.x + radius) * inv)
    const minimumY = Math.floor((point.y - radius) * inv)
    const maximumY = Math.floor((point.y + radius) * inv)
    const grid = this.grid
    const hasOverflow = this.overflow.size > 0
    for (let cellX = minimumX; cellX <= maximumX; cellX += 1) {
      const gx = cellX + GRID_HALF
      const inX = gx >= 0 && gx < GRID_SPAN
      const rowOffset = gx << 6
      for (let cellY = minimumY; cellY <= maximumY; cellY += 1) {
        const gy = cellY + GRID_HALF
        let bucket: T[] | undefined
        if (inX && gy >= 0 && gy < GRID_SPAN) {
          bucket = grid[rowOffset | gy]
        } else if (hasOverflow) {
          bucket = this.overflow.get((cellX + 32768) * 65536 + cellY + 32768)
        }
        if (bucket === undefined) continue
        for (let k = 0; k < bucket.length; k += 1) output.push(bucket[k])
      }
    }
    return output
  }
}
