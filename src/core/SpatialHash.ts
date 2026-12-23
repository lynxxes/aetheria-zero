export interface SpatialEntity {
  id: string;
  x: number;
  y: number;
}

/**
 * Uniform-grid spatial hash for O(1) cell-bucketed neighbor lookups
 * (combat targeting, social proximity, and Click-to-Follow hit-testing).
 * Avoids O(N^2) scans as agent population scales to 1,500+.
 */
export class SpatialHash<T extends SpatialEntity> {
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, T[]>();

  constructor(cellSize = 4) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
  }

  private cellKey(cx: number, cy: number): number {
    // Supports signed coordinates in [-32768, 32767] without string allocations
    return ((cx + 32768) & 0xffff) | (((cy + 32768) & 0xffff) << 16);
  }

  clear(): void {
    this.buckets.clear();
  }

  insert(entity: T): void {
    const cx = Math.floor(entity.x * this.invCellSize);
    const cy = Math.floor(entity.y * this.invCellSize);
    const key = this.cellKey(cx, cy);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(entity);
  }

  rebuild(entities: readonly T[], predicate?: (entity: T) => boolean): void {
    this.clear();
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (!predicate || predicate(entity)) {
        this.insert(entity);
      }
    }
  }

  /** Returns all entities within Euclidean radius of (x, y) */
  queryRadius(
    x: number,
    y: number,
    radius: number,
    predicate?: (entity: T) => boolean,
  ): T[] {
    const results: T[] = [];
    const r2 = radius * radius;
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCy = Math.floor((y - radius) * this.invCellSize);
    const maxCy = Math.floor((y + radius) * this.invCellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= r2) {
            if (!predicate || predicate(item)) {
              results.push(item);
            }
          }
        }
      }
    }
    return results;
  }

  /** Returns the nearest entity within maxRadius matching optional predicate */
  findNearest(
    x: number,
    y: number,
    maxRadius: number,
    predicate?: (entity: T) => boolean,
  ): T | null {
    let best: T | null = null;
    let bestDistSq = maxRadius * maxRadius;
    const minCx = Math.floor((x - maxRadius) * this.invCellSize);
    const maxCx = Math.floor((x + maxRadius) * this.invCellSize);
    const minCy = Math.floor((y - maxRadius) * this.invCellSize);
    const maxCy = Math.floor((y + maxRadius) * this.invCellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dy = item.y - y;
          const distSq = dx * dx + dy * dy;
          if (distSq <= bestDistSq) {
            if (!predicate || predicate(item)) {
              bestDistSq = distSq;
              best = item;
            }
          }
        }
      }
    }
    return best;
  }

  getCellSize(): number {
    return this.cellSize;
  }
}
