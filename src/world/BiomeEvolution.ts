import { hash2DFloat } from '../core/rng';
import type { WorldState } from '../sim/WorldState';
import { CHUNK_SIZE, TileType } from '../types/world';
import { deriveTileFrom5Axes } from './ChunkManager';

export interface AxisMutation {
  elevation?: number;
  moisture?: number;
  temperature?: number;
  fertility?: number;
  aether?: number;
}

/**
 * Dynamic 5-Axis Biome Evolution & Threshold-Only Sparse Delta Engine.
 *
 * Mutates underlying (elevation, moisture, temperature, fertility, aether) axes
 * via both natural geology (volcanic islands rising, creeks increasing moisture)
 * and player activity (logging, irrigation, sapling conservation, Aether pulses).
 *
 * STRICT STORAGE RULE: Only writes a sparse tile delta to ChunkManager/IndexedDB
 * when a mutated tile actually crosses a biome boundary.
 */
export class BiomeEvolution {
  private geologyTimer = 14.0;

  update(world: WorldState, dt: number): void {
    this.geologyTimer -= dt;
    if (this.geologyTimer <= 0) {
      this.geologyTimer = world.rng.range(16, 28);
      this.runNaturalGeologyPulse(world);
    }
  }

  /**
   * Mutates 5-axis fields at (tx, ty) and ONLY saves a sparse tile delta
   * if the derived tile crosses a biome boundary.
   */
  mutateTileAxes(
    world: WorldState,
    tx: number,
    ty: number,
    delta: AxisMutation,
  ): boolean {
    const itx = Math.floor(tx);
    const ity = Math.floor(ty);
    const cx = Math.floor(itx / CHUNK_SIZE);
    const cy = Math.floor(ity / CHUNK_SIZE);
    if (cx === 0 && cy === 0) return false; // Protect pre-designed Root Town

    const chunk = world.chunks.getChunk(cx, cy);
    if (!chunk || !chunk.elevation || !chunk.moisture || !chunk.temperature || !chunk.fertility || !chunk.aether) {
      return false;
    }

    const lx = ((itx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const ly = ((ity % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const idx = ly * CHUNK_SIZE + lx;

    const currentTile = chunk.tiles[idx] as TileType;
    // Never overwrite roads, docks, walls, or macro-landmark stonework
    if (
      currentTile === TileType.Cobble ||
      currentTile === TileType.DirtPath ||
      currentTile === TileType.Bridge ||
      currentTile === TileType.Dock ||
      currentTile === TileType.Wall ||
      currentTile === TileType.WaterTempleFloor ||
      currentTile === TileType.ZigguratStone ||
      currentTile === TileType.FrozenKeepFloor ||
      currentTile === TileType.ChaosGate
    ) {
      return false;
    }

    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    if (delta.elevation) chunk.elevation[idx] = clamp01(chunk.elevation[idx] + delta.elevation);
    if (delta.moisture) chunk.moisture[idx] = clamp01(chunk.moisture[idx] + delta.moisture);
    if (delta.temperature) chunk.temperature[idx] = clamp01(chunk.temperature[idx] + delta.temperature);
    if (delta.fertility) chunk.fertility[idx] = clamp01(chunk.fertility[idx] + delta.fertility);
    if (delta.aether) chunk.aether[idx] = clamp01(chunk.aether[idx] + delta.aether);

    const detail = hash2DFloat(world.seed + 307, itx, ity);
    let nextTile = deriveTileFrom5Axes(
      chunk.elevation[idx],
      chunk.moisture[idx],
      chunk.temperature[idx],
      chunk.fertility[idx],
      chunk.aether[idx],
      detail,
    );

    // Rising ocean shoal crossing elevation >= 0.35 emerges as a sandy volcanic islet!
    if (
      (currentTile === TileType.DeepOcean || currentTile === TileType.CoastalShoal) &&
      chunk.elevation[idx] >= 0.35
    ) {
      nextTile = detail < 0.2 ? TileType.PalmTree : TileType.Sand;
    }

    // THRESHOLD SAVE: Only commit sparse delta if tile crossed a biome boundary!
    if (nextTile !== currentTile) {
      world.chunks.setTileDelta(itx, ity, nextTile);
      world.biomeEvolutionShifts++;
      return true;
    }
    return false;
  }

  /** Player activity hooks: logging dries soil, irrigation enriches fertility, Aether ripples corrupt */
  applyPlayerLogging(world: WorldState, tx: number, ty: number): void {
    this.mutateTileAxes(world, tx, ty, { moisture: -0.08, fertility: -0.06 });
  }

  applyPlayerIrrigation(world: WorldState, tx: number, ty: number): void {
    this.mutateTileAxes(world, tx, ty, { moisture: 0.09, fertility: 0.1 });
  }

  applyAetherPulse(world: WorldState, tx: number, ty: number): void {
    this.mutateTileAxes(world, tx, ty, { aether: 0.12 });
  }

  private runNaturalGeologyPulse(world: WorldState): void {
    const chunks = Array.from(world.chunks.getLoadedChunks()).filter(
      (c) => !(c.cx === 0 && c.cy === 0),
    );
    if (chunks.length === 0) return;

    const chosen = world.rng.pick(chunks);
    const lx = world.rng.int(2, CHUNK_SIZE - 3);
    const ly = world.rng.int(2, CHUNK_SIZE - 3);
    const wx = chosen.cx * CHUNK_SIZE + lx;
    const wy = chosen.cy * CHUNK_SIZE + ly;

    // 1. Volcanic ocean uplift (raises seabed toward shoals / sand islands)
    if (chosen.biome === 'ocean' || chosen.biome === 'island') {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          this.mutateTileAxes(world, wx + dx, wy + dy, { elevation: 0.045 });
        }
      }
      return;
    }

    // 2. Natural creek moisture / fertility swell
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.mutateTileAxes(world, wx + dx, wy + dy, {
          moisture: 0.05,
          fertility: 0.04,
        });
      }
    }
  }
}
