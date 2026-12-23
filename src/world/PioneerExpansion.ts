import type { Agent } from '../types/agent';
import type { FrontierOutpost } from '../types/endgame';
import { CHUNK_SIZE, TileType, chunkKey } from '../types/world';
import { spawnFreshNovice } from '../sim/AgentFactory';
import type { WorldState } from '../sim/WorldState';
import type { BiomeEvolution } from './BiomeEvolution';

export const BASE_POPULATION_CAP = 150;
export const MAX_POPULATION_CAP = 1500;
export const OUTPOST_HOUSING_BONUS = 120;
export const TREE_CONSERVATION_THRESHOLD = 0.2;

const OUTPOST_NAMES = [
  'Verdant Reach',
  'Timberwatch',
  'Suncrest Hold',
  'Mistvale Camp',
  'Amber Crossing',
  'Cinderpost',
  'Starfall Hamlet',
  'Mossgate',
  'Oakhaven',
  'Driftwood Watch',
  'Cobalt Outpost',
  'Dawnridge',
];

const EXPANSION_RING: ReadonlyArray<[number, number]> = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [2, 0],
  [0, 2],
  [-2, 0],
  [0, -2],
  [2, 1],
  [-2, 1],
  [1, 2],
  [-1, 2],
];

/**
 * Population-Gated Frontier Expansion & Forest Conservation System.
 *
 * - Scales total population from 150 toward 1,500 strictly as Frontier Outposts
 *   are founded by high-Wanderlust Pioneer agents.
 * - Hardwires the Conservation Rule: if local chunk tree density drops below 20%,
 *   planting saplings automatically outscores chopping timber.
 */
export class PioneerExpansion {
  private dispatchTimer = 18;
  private saplingGrowTimer = 25;
  private readonly claimedExpansionChunks = new Set<string>();
  private readonly biomeEvolution?: BiomeEvolution;

  constructor(biomeEvolution?: BiomeEvolution) {
    this.biomeEvolution = biomeEvolution;
  }

  getPopulationCap(world: WorldState): number {
    return Math.min(
      MAX_POPULATION_CAP,
      BASE_POPULATION_CAP + world.outposts.length * OUTPOST_HOUSING_BONUS,
    );
  }

  /**
   * Hardwired conservation rule: returns 'plant' whenever tree density < 20%,
   * otherwise 'chop'.
   */
  decideForestryAction(world: WorldState, cx: number, cy: number): 'plant' | 'chop' {
    const density = world.chunks.getChunkTreeDensity(cx, cy);
    return density < TREE_CONSERVATION_THRESHOLD ? 'plant' : 'chop';
  }

  update(world: WorldState, dt: number): void {
    // 1. Periodically mature planted saplings into full trees
    this.saplingGrowTimer -= dt;
    if (this.saplingGrowTimer <= 0) {
      this.saplingGrowTimer = 22;
      this.matureSaplings(world);
    }

    // 2. Check population-gated frontier expansion trigger
    this.dispatchTimer -= dt;
    if (this.dispatchTimer <= 0) {
      this.dispatchTimer = world.rng.range(24, 38);
      this.tryDispatchPioneer(world);
    }
  }

  private matureSaplings(world: WorldState): void {
    for (const chunk of world.chunks.getLoadedChunks()) {
      const startX = chunk.cx * CHUNK_SIZE;
      const startY = chunk.cy * CHUNK_SIZE;
      for (let i = 0; i < chunk.tiles.length; i++) {
        if ((chunk.tiles[i] as TileType) === TileType.Sapling && world.rng.chance(0.25)) {
          const lx = i % CHUNK_SIZE;
          const ly = Math.floor(i / CHUNK_SIZE);
          world.chunks.setTileDelta(startX + lx, startY + ly, TileType.Tree);
        }
      }
    }
  }

  private tryDispatchPioneer(world: WorldState): void {
    const cap = this.getPopulationCap(world);
    if (world.agents.length >= MAX_POPULATION_CAP) return;

    // Only expand when local housing density is near threshold (>= 90% full)
    if (world.agents.length < cap * 0.9) return;

    // Pick next unsettled frontier chunk
    let targetCoords: [number, number] | null = null;
    for (const coords of EXPANSION_RING) {
      const key = chunkKey(coords[0], coords[1]);
      if (this.claimedExpansionChunks.has(key)) continue;
      const existing = world.chunks.getChunk(coords[0], coords[1]);
      if (existing && existing.settled) continue;
      targetCoords = coords;
      break;
    }
    if (!targetCoords) return;

    // Pick a free high-Wanderlust Pioneer (or adventurous agent)
    const candidates = world.agents.filter(
      (a) =>
        a.online &&
        (a.archetype === 'Pioneer' || a.wanderlust >= 0.72) &&
        (a.activity === 'wandering' || a.activity === 'idle' || a.activity === 'sitting'),
    );
    if (candidates.length === 0) return;
    candidates.sort((a, b) => b.wanderlust - a.wanderlust);
    const pioneer = candidates[0];

    const [cx, cy] = targetCoords;
    const key = chunkKey(cx, cy);
    this.claimedExpansionChunks.add(key);

    // Ensure the target frontier chunk is generated and find a dry clearing
    world.chunks.getOrCreateChunk(cx, cy);
    const center = world.chunks.findNearestWalkableTile(
      cx * CHUNK_SIZE + 16,
      cy * CHUNK_SIZE + 16,
      10,
    );

    pioneer.activity = 'pioneering';
    pioneer.pioneerChunkKey = key;
    pioneer.targetX = center.x;
    pioneer.targetY = center.y;
    pioneer.objectiveText = `Pioneering frontier chunk (${cx}, ${cy})`;
    world.pushMemory(pioneer, `Set out to pioneer Frontier Chunk (${cx}, ${cy})`);
  }

  /**
   * Called by AIScheduler when a Pioneer reaches their target frontier chunk:
   * applies the <20% tree conservation rule (plant saplings vs chop timber),
   * stamps the Frontier Outpost, and welcomes new settlers into the world.
   */
  completePioneerWork(world: WorldState, pioneer: Agent): void {
    const cx = Math.floor(pioneer.x / CHUNK_SIZE);
    const cy = Math.floor(pioneer.y / CHUNK_SIZE);

    // Guard: never stamp a Frontier Outpost inside Root Town (0,0) or wrong chunk
    const curKey = chunkKey(cx, cy);
    if ((cx === 0 && cy === 0) || (pioneer.pioneerChunkKey && curKey !== pioneer.pioneerChunkKey)) {
      if (pioneer.pioneerChunkKey) {
        const [tcx, tcy] = pioneer.pioneerChunkKey.split(',').map(Number);
        if (!Number.isNaN(tcx) && !Number.isNaN(tcy)) {
          const dest = world.chunks.findNearestWalkableTile(
            tcx * CHUNK_SIZE + 16,
            tcy * CHUNK_SIZE + 16,
            10,
          );
          pioneer.targetX = dest.x;
          pioneer.targetY = dest.y;
          return;
        }
      }
      pioneer.activity = 'wandering';
      pioneer.pioneerChunkKey = null;
      return;
    }

    const chunk = world.chunks.getOrCreateChunk(cx, cy);

    const centerX = Math.floor(pioneer.x);
    const centerY = Math.floor(pioneer.y);

    // Apply hardwired Conservation Rule around the clearing
    const action = this.decideForestryAction(world, cx, cy);
    if (action === 'plant') {
      // Tree density < 20% -> planting saplings outscores chopping!
      let planted = 0;
      for (let dy = -5; dy <= 5 && planted < 8; dy++) {
        for (let dx = -5; dx <= 5 && planted < 8; dx++) {
          if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
          const tx = centerX + dx;
          const ty = centerY + dy;
          const tile = world.chunks.getTileAt(tx, ty);
          if (tile === TileType.Grass || tile === TileType.GrassAlt) {
            if (world.rng.chance(0.28)) {
              world.chunks.setTileDelta(tx, ty, TileType.Sapling);
              this.biomeEvolution?.applyPlayerIrrigation(world, tx, ty);
              planted++;
            }
          }
        }
      }
      world.pushMemory(pioneer, `Conservation rule: planted ${planted} saplings (<20% trees)`);
    } else {
      // Tree density >= 20% -> clear space for outpost timber
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tx = centerX + dx;
          const ty = centerY + dy;
          if (world.chunks.getTileAt(tx, ty) === TileType.Tree) {
            world.chunks.setTileDelta(tx, ty, TileType.DirtPath);
            this.biomeEvolution?.applyPlayerLogging(world, tx, ty);
          }
        }
      }
    }

    // Stamp cobble outpost square + Cottage + Watchtower
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = centerX + dx;
        const ty = centerY + dy;
        const t = world.chunks.getTileAt(tx, ty);
        if (t !== TileType.Water) {
          world.chunks.setTileDelta(tx, ty, TileType.Cobble);
        }
      }
    }

    const outpostIdx = world.outposts.length + 1;
    const outpostName =
      OUTPOST_NAMES[(outpostIdx - 1) % OUTPOST_NAMES.length] ??
      `Frontier Post ${outpostIdx}`;

    world.chunks.addBuilding({
      id: `outpost-${outpostIdx}-cottage`,
      kind: 'cottage',
      tileX: centerX - 3,
      tileY: centerY - 3,
      widthTiles: 2,
      heightTiles: 2,
      label: `${outpostName} Hall`,
    });
    world.chunks.addBuilding({
      id: `outpost-${outpostIdx}-tower`,
      kind: 'watchtower',
      tileX: centerX + 2,
      tileY: centerY - 3,
      widthTiles: 2,
      heightTiles: 2,
    });

    chunk.settled = true;

    const outpost: FrontierOutpost = {
      id: `outpost-${outpostIdx}`,
      name: outpostName,
      cx,
      cy,
      centerX,
      centerY,
      founderHandle: pioneer.handle,
      foundedAt: world.simTime,
      housingBonus: OUTPOST_HOUSING_BONUS,
    };
    world.outposts.push(outpost);

    world.zoneLabels.push({
      id: outpost.id,
      name: `OUTPOST: ${outpostName.toUpperCase()}`,
      subtitle: `Founded by ${pioneer.handle}`,
      tileX: centerX,
      tileY: centerY + 3,
      kind: 'outpost',
    });

    pioneer.activity = 'wandering';
    pioneer.pioneerChunkKey = null;
    pioneer.objectiveText = `Founded ${outpostName}!`;
    world.triggerEmote(pioneer, 'gg');
    world.spawnLightBeam(pioneer.x, pioneer.y, 'levelup');
    world.pushMemory(pioneer, `Founded Frontier Outpost [${outpostName}]!`);
    world.recordEvent(
      `Pioneer ${pioneer.handle} founded Outpost [${outpostName}]!`,
      centerX,
      centerY,
      'pioneer',
    );

    // Smoothly grow population with a small wave of new Lv. 1–4 settlers (respecting 1,500 cap)
    const room = Math.min(12, MAX_POPULATION_CAP - world.agents.length);
    for (let s = 0; s < room; s++) {
      spawnFreshNovice(world, centerX + world.rng.range(-2, 2), centerY + world.rng.range(1, 3));
    }
  }
}
