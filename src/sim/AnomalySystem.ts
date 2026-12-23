import { CHUNK_SIZE, TileType } from '../types/world';
import type { WorldState } from './WorldState';

const OUTER_FRONTIER_CHUNKS: ReadonlyArray<[number, number]> = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [2, 0],
  [-2, 0],
  [0, 2],
  [0, -2],
];

/**
 * The Anomaly Layer (.hack// liminal atmosphere).
 *
 * STRICT RULE: Zero UI fanfare — NEVER posts to Server Ticker or HUD notifications.
 * Spawns exclusively in outer frontier chunks (|cx| + |cy| >= 2) for observant watchers.
 */
export class AnomalySystem {
  private rollTimer = 28;
  private echoShrineCooldown = 960; // 15-20 minutes (900-1200s)
  private nextAnomalyId = 1;

  /**
   * Quietly seeds initial subtle anomalies in outer frontier chunks (|cx|+|cy| >= 2)
   * without any UI notification, so watchers panning beyond the main fields can discover them.
   */
  seedInitialFrontier(world: WorldState): void {
    this.spawnFlickeringTile(world, 1, 1);
    this.spawnHoodedWanderer(world, -1, 1);
    this.spawnEchoShrine(world, 1, -1);
  }

  update(world: WorldState, dt: number): void {
    // 1. Update active anomalies (expiry, Wanderer static dissolution, Echo Shrine aura)
    for (let i = world.anomalies.length - 1; i >= 0; i--) {
      const an = world.anomalies[i];

      if (an.dissolving !== undefined) {
        an.dissolving += dt * 1.4;
        if (an.dissolving >= 1) {
          if (world.selectedAnomalyId === an.id) world.selectedAnomalyId = null;
          world.anomalies.splice(i, 1);
        }
        continue;
      }

      if (world.simTime >= an.expiresAt) {
        if (an.kind === 'flickering_tile') {
          // Snaps back cleanly to normal grass
          world.chunks.setTileDelta(Math.floor(an.x), Math.floor(an.y), TileType.Grass);
        }
        if (world.selectedAnomalyId === an.id) world.selectedAnomalyId = null;
        world.anomalies.splice(i, 1);
        continue;
      }

      // Hooded Wanderer: dissolves into static pixels if ANY agent walks within 3 tiles
      if (an.kind === 'hooded_wanderer') {
        const intruder = world.agentHash.findNearest(
          an.x,
          an.y,
          3.0,
          (a) => a.online && a.activity !== 'offline' && a.activity !== 'in_dungeon',
        );
        if (intruder) {
          an.dissolving = 0.01;
        }
      }

      // Echo Shrine: any agent passing within 2 tiles gains temporary violet aura & emits /...
      if (an.kind === 'echo_shrine') {
        const passers = world.agentHash.queryRadius(
          an.x,
          an.y,
          2.1,
          (a) => a.online && a.echoAuraTimer <= 0,
        );
        for (const p of passers) {
          p.echoAuraTimer = 18.0;
          world.triggerEmote(p, 'dots');
          world.pushMemory(p, 'Felt a strange resonance near a silent monolith...');
        }
      }
    }

    // 2. Corrupted Chaos Gate ripple quietly manifests a frontier anomaly
    if (world.pendingAnomalyRipple) {
      world.pendingAnomalyRipple = false;
      const [cx, cy] = world.rng.pick(OUTER_FRONTIER_CHUNKS);
      if (world.rng.chance(0.5)) this.spawnGhostParty(world, cx, cy);
      else this.spawnFlickeringTile(world, cx, cy);
    }

    // 3. Low-probability rolling frontier spawns (zero fanfare)
    this.rollTimer -= dt;
    if (this.rollTimer <= 0) {
      this.rollTimer = world.rng.range(35, 65);
      if (world.anomalies.length < 5 && world.rng.chance(0.45)) {
        const [cx, cy] = world.rng.pick(OUTER_FRONTIER_CHUNKS);
        const r = world.rng.next();
        if (r < 0.4) this.spawnFlickeringTile(world, cx, cy);
        else if (r < 0.72) this.spawnGhostParty(world, cx, cy);
        else this.spawnHoodedWanderer(world, cx, cy);
      }
    }

    // 4. Echo Shrine spawns once per 15-20 minutes (900-1200s) in an outer frontier chunk
    this.echoShrineCooldown -= dt;
    if (this.echoShrineCooldown <= 0) {
      this.echoShrineCooldown = world.rng.range(900, 1200);
      const [cx, cy] = world.rng.pick(OUTER_FRONTIER_CHUNKS);
      this.spawnEchoShrine(world, cx, cy);
    }
  }

  private spawnFlickeringTile(world: WorldState, cx: number, cy: number): void {
    if (Math.abs(cx) + Math.abs(cy) < 2) return;
    world.chunks.getOrCreateChunk(cx, cy);
    const tx = cx * CHUNK_SIZE + world.rng.int(6, 25);
    const ty = cy * CHUNK_SIZE + world.rng.int(6, 25);
    const safe = world.chunks.findNearestWalkableTile(tx, ty, 6);

    world.anomalies.push({
      id: `anom-${this.nextAnomalyId++}`,
      kind: 'flickering_tile',
      cx,
      cy,
      x: Math.floor(safe.x) + 0.5,
      y: Math.floor(safe.y) + 0.5,
      spawnedAt: world.simTime,
      expiresAt: world.simTime + world.rng.range(180, 300), // 3-5 minutes
    });
  }

  private spawnHoodedWanderer(world: WorldState, cx: number, cy: number): void {
    if (Math.abs(cx) + Math.abs(cy) < 2) return;
    if (world.anomalies.some((a) => a.kind === 'hooded_wanderer')) return;

    const chunk = world.chunks.getOrCreateChunk(cx, cy);
    // Prefer standing beside ruins or water
    let bestX = cx * CHUNK_SIZE + 16;
    let bestY = cy * CHUNK_SIZE + 16;
    for (let i = 0; i < chunk.tiles.length; i++) {
      const t = chunk.tiles[i] as TileType;
      if (t === TileType.Water || t === TileType.Ruins) {
        const lx = i % CHUNK_SIZE;
        const ly = Math.floor(i / CHUNK_SIZE);
        const wx = cx * CHUNK_SIZE + lx + 1;
        const wy = cy * CHUNK_SIZE + ly;
        if (world.chunks.isWalkable(wx, wy)) {
          bestX = wx;
          bestY = wy;
          break;
        }
      }
    }
    const safe = world.chunks.findNearestWalkableTile(bestX, bestY, 6);

    world.anomalies.push({
      id: `anom-${this.nextAnomalyId++}`,
      kind: 'hooded_wanderer',
      cx,
      cy,
      x: safe.x,
      y: safe.y,
      spawnedAt: world.simTime,
      expiresAt: world.simTime + world.rng.range(240, 420),
    });
  }

  private spawnGhostParty(world: WorldState, cx: number, cy: number): void {
    if (Math.abs(cx) + Math.abs(cy) < 2) return;
    world.chunks.getOrCreateChunk(cx, cy);
    const safe = world.chunks.findNearestWalkableTile(
      cx * CHUNK_SIZE + world.rng.int(8, 24),
      cy * CHUNK_SIZE + world.rng.int(8, 24),
      6,
    );

    world.anomalies.push({
      id: `anom-${this.nextAnomalyId++}`,
      kind: 'ghost_party',
      cx,
      cy,
      x: safe.x,
      y: safe.y,
      spawnedAt: world.simTime,
      expiresAt: world.simTime + 45, // Loops for 45 seconds then fades out
      ghostOffsets: [
        { dx: -1.0, dy: -0.4, phase: 0 },
        { dx: 1.0, dy: -0.2, phase: 2.1 },
        { dx: 0.0, dy: 0.9, phase: 4.2 },
      ],
    });
  }

  private spawnEchoShrine(world: WorldState, cx: number, cy: number): void {
    if (Math.abs(cx) + Math.abs(cy) < 2) return;
    world.chunks.getOrCreateChunk(cx, cy);
    const safe = world.chunks.findNearestWalkableTile(
      cx * CHUNK_SIZE + world.rng.int(8, 24),
      cy * CHUNK_SIZE + world.rng.int(8, 24),
      6,
    );

    world.anomalies.push({
      id: `anom-${this.nextAnomalyId++}`,
      kind: 'echo_shrine',
      cx,
      cy,
      x: safe.x,
      y: safe.y,
      spawnedAt: world.simTime,
      expiresAt: world.simTime + 900,
    });
  }
}
