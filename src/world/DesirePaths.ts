import { TileType } from '../types/world';
import type { ChunkManager } from './ChunkManager';

export const DESIRE_DIRT_THRESHOLD = 25;
export const DESIRE_COBBLE_THRESHOLD = 100;

/**
 * Tracks per-tile foot traffic and automatically upgrades natural terrain
 * into worn desire paths and cobblestone roads as sparse tile deltas:
 * - 25 steps: Grass / GrassAlt / Flowers -> DirtPath
 * - 100 steps: DirtPath -> Cobble
 */
export function recordDesirePathStep(
  chunks: ChunkManager,
  tx: number,
  ty: number,
): 'dirt' | 'cobble' | null {
  const traffic = chunks.incrementFootTraffic(tx, ty);
  if (traffic <= 0) return null;

  const tile = chunks.getTileAt(tx, ty);

  if (
    traffic >= DESIRE_DIRT_THRESHOLD &&
    (tile === TileType.Grass ||
      tile === TileType.GrassAlt ||
      tile === TileType.Flowers)
  ) {
    chunks.setTileDelta(tx, ty, TileType.DirtPath);
    return 'dirt';
  }

  if (traffic >= DESIRE_COBBLE_THRESHOLD && tile === TileType.DirtPath) {
    chunks.setTileDelta(tx, ty, TileType.Cobble);
    return 'cobble';
  }

  return null;
}
