import { SimplexNoise2D } from '../core/noise';
import { hash2DFloat } from '../core/rng';
import {
  CHUNK_SIZE,
  TileType,
  chunkKey,
  isTileWalkable,
  tileDeltaKey,
  type BiomeKind,
  type Building,
  type ChunkData,
  type TileDelta,
  type WorldLandmark,
} from '../types/world';
import { stampLandmarkIfEligible } from './LandmarkGen';
import { generateRootTownChunk } from './RootTownGen';

/**
 * Pure 5-axis biome tile derivation used by both ChunkManager generation
 * and BiomeEvolution threshold-save checks.
 */
export function deriveTileFrom5Axes(
  elev: number,
  moist: number,
  temp: number,
  fert: number,
  aether: number,
  detail: number,
): TileType {
  // High Aether corruption threshold (can be crossed during player/geological evolution)
  if (aether > 0.92 && elev >= 0.35) {
    return TileType.Glitch;
  }

  // Axis 1: Elevation < 0.35 -> Deep Ocean / Coastal Shoals
  if (elev < 0.24) return TileType.DeepOcean;
  if (elev < 0.35) return TileType.CoastalShoal;

  // Axis 3: Temperature < 0.28 -> Snow Lands
  if (temp < 0.28) {
    if (moist > 0.5 && detail < 0.45) return TileType.FrostedPine;
    return TileType.Snow;
  }

  // Axis 3 + 2: Temperature > 0.72 && Moisture > 0.65 -> Rainforest
  if (temp > 0.72 && moist > 0.65) {
    if (detail < 0.38) return TileType.JungleCanopy;
    if (fert > 0.56 && detail > 0.87) return TileType.ExoticHerb;
    return TileType.RainforestFloor;
  }

  // Mid-temperature splits cleanly into Plains (low moisture) & Forest (mid-high moisture)
  if (moist > 0.54) {
    if (detail < 0.46) return TileType.Tree;
    return detail < 0.72 ? TileType.GrassAlt : TileType.Grass;
  }

  if (fert > 0.58 && detail < 0.12) return TileType.Flowers;
  return detail < 0.48 ? TileType.GrassAlt : TileType.Grass;
}

/**
 * Deterministic 32x32 chunk streamer with 5-axis derived biomes
 * (elevation, moisture, temperature, fertility, aether), Island sand/palm detection,
 * Macro-Landmarks, maritime walkability, and sparse tile delta overrides.
 */
export class ChunkManager {
  readonly seed: number;
  private readonly elevationNoise: SimplexNoise2D;
  private readonly moistureNoise: SimplexNoise2D;
  private readonly temperatureNoise: SimplexNoise2D;
  private readonly fertilityNoise: SimplexNoise2D;
  private readonly aetherNoise: SimplexNoise2D;

  private readonly chunks = new Map<string, ChunkData>();
  private readonly tileDeltas = new Map<string, TileDelta>();
  private readonly blockedBuildingTiles = new Set<string>();
  readonly landmarks: WorldLandmark[] = [];

  constructor(seed: number) {
    this.seed = seed;
    this.elevationNoise = new SimplexNoise2D(seed ^ 0x51a7c0de);
    this.moistureNoise = new SimplexNoise2D(seed ^ 0x93b1f20d);
    this.temperatureNoise = new SimplexNoise2D(seed ^ 0x2c4e8a1b);
    this.fertilityNoise = new SimplexNoise2D(seed ^ 0x7719ab35);
    this.aetherNoise = new SimplexNoise2D(seed ^ 0xdeadbeef);

    // Pre-generate Root Town (0,0), adjoining fields, and the 3 deterministic Macro-Landmark frontier chunks
    for (let cy = -1; cy <= 1; cy++) {
      for (let cx = -1; cx <= 1; cx++) {
        this.getOrCreateChunk(cx, cy);
      }
    }
    this.getOrCreateChunk(-2, 0); // Water Temple ocean frontier
    this.getOrCreateChunk(0, -2); // Frozen Keep snow frontier
  }

  getLoadedChunks(): IterableIterator<ChunkData> {
    return this.chunks.values();
  }

  getChunk(cx: number, cy: number): ChunkData | undefined {
    return this.chunks.get(chunkKey(cx, cy));
  }

  getOrCreateChunk(cx: number, cy: number): ChunkData {
    const key = chunkKey(cx, cy);
    const existing = this.chunks.get(key);
    if (existing) return existing;

    const chunk =
      cx === 0 && cy === 0
        ? generateRootTownChunk(this.seed)
        : this.generate5AxisChunk(cx, cy);

    for (const b of chunk.buildings) {
      this.registerBuildingFootprint(b);
    }

    // Apply any persisted sparse deltas inside this chunk
    const startX = cx * CHUNK_SIZE;
    const startY = cy * CHUNK_SIZE;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const delta = this.tileDeltas.get(tileDeltaKey(startX + lx, startY + ly));
        if (delta) {
          const idx = ly * CHUNK_SIZE + lx;
          chunk.tiles[idx] = delta.tile;
          if (delta.traffic !== undefined) chunk.traffic[idx] = delta.traffic;
        }
      }
    }

    this.chunks.set(key, chunk);
    return chunk;
  }

  private registerBuildingFootprint(b: Building): void {
    for (let dy = 0; dy < b.heightTiles; dy++) {
      for (let dx = 0; dx < b.widthTiles; dx++) {
        this.blockedBuildingTiles.add(tileDeltaKey(b.tileX + dx, b.tileY + dy));
      }
    }
  }

  private generate5AxisChunk(cx: number, cy: number): ChunkData {
    const total = CHUNK_SIZE * CHUNK_SIZE;
    const tiles = new Uint8Array(total);
    const traffic = new Uint16Array(total);
    const elevation = new Float32Array(total);
    const moisture = new Float32Array(total);
    const temperature = new Float32Array(total);
    const fertility = new Float32Array(total);
    const aether = new Float32Array(total);
    const buildings: Building[] = [];

    const worldStartX = cx * CHUNK_SIZE;
    const worldStartY = cy * CHUNK_SIZE;

    let waterCount = 0;
    let snowCount = 0;
    let rainCount = 0;
    let forestCount = 0;

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      const wy = worldStartY + ly;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = worldStartX + lx;
        const idx = ly * CHUNK_SIZE + lx;

        // 5-Axis Deterministic Noise Sampling [0.0..1.0]
        let elev = this.elevationNoise.fbm(wx * 0.036, wy * 0.036, 3);
        let moist = this.moistureNoise.fbm(wx * 0.048 + 19.3, wy * 0.048 - 7.1, 3);
        // Low-frequency temperature noise with gentle north-cold / south-warm planetary gradient
        const rawTemp = this.temperatureNoise.fbm(wx * 0.02 - 41.2, wy * 0.02 + 27.9, 2);
        const latBias = Math.max(-0.34, Math.min(0.34, wy * 0.0045));
        let temp = Math.max(0, Math.min(1, rawTemp + latBias));
        const fert = this.fertilityNoise.fbm(wx * 0.055 + 73.1, wy * 0.055 + 11.4, 2);
        const aeth = this.aetherNoise.fbm(wx * 0.06 - 91.5, wy * 0.06 + 52.8, 2) * 0.85;
        const detail = hash2DFloat(this.seed + 307, wx, wy);

        // Keep immediate starter ring around Root Town (|cx|+|cy| == 1) largely dry & approachable
        if (Math.abs(cx) + Math.abs(cy) === 1) {
          elev = Math.max(0.37, elev * 0.8 + 0.15);
          if (cx === 1 && cy === 0) moist = Math.max(0.56, moist); // East Verdant Woods
        }

        // Encourage distinct ocean/island basin in western outer frontier (-2,0) & snow in (0,-2) & rainforest in (1,1)
        if (cx <= -2) {
          elev = Math.max(0.05, elev - 0.16);
        }
        if (cy <= -2) {
          temp = Math.min(0.24, temp * 0.65);
        }
        if (cx >= 1 && cy >= 1) {
          temp = Math.max(0.75, temp);
          moist = Math.max(0.68, moist);
        }

        elevation[idx] = elev;
        moisture[idx] = moist;
        temperature[idx] = temp;
        fertility[idx] = fert;
        aether[idx] = aeth;

        let tile = deriveTileFrom5Axes(elev, moist, temp, fert, aeth, detail);

        // North Ruins flavor in (0,-1)
        if (cx === 0 && cy === -1 && elev > 0.62 && detail < 0.13) {
          tile = TileType.Ruins;
        }

        // Open scenic clearing right outside South Gate (top of chunk 0,1)
        if (cx === 0 && cy === 1 && ly < 5 && lx >= 8 && lx <= 23) {
          if (tile === TileType.Water || tile === TileType.Tree || tile === TileType.DeepOcean || tile === TileType.CoastalShoal) {
            tile = detail < 0.16 ? TileType.Flowers : TileType.Grass;
          }
        }

        // Carve cardinal dirt roads & wooden bridges extending from Root Town
        const onNSRoad = cx === 0 && Math.abs(cy) <= 1 && (lx === 15 || lx === 16);
        const onEWRoad = cy === 0 && Math.abs(cx) <= 1 && (ly === 14 || ly === 15);
        if (onNSRoad || onEWRoad) {
          tile =
            tile === TileType.Water ||
            tile === TileType.DeepOcean ||
            tile === TileType.CoastalShoal
              ? TileType.Bridge
              : TileType.DirtPath;
        }

        tiles[idx] = tile;

        if (tile === TileType.DeepOcean || tile === TileType.CoastalShoal || tile === TileType.Water) {
          waterCount++;
        } else if (tile === TileType.Snow || tile === TileType.FrostedPine) {
          snowCount++;
        } else if (tile === TileType.RainforestFloor || tile === TileType.JungleCanopy || tile === TileType.ExoticHerb) {
          rainCount++;
        } else if (tile === TileType.Tree) {
          forestCount++;
        }
      }
    }

    // Post-pass: Island Sand Borders & Palm Trees on land pockets touching Ocean/Shoals
    let sandCount = 0;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const idx = ly * CHUNK_SIZE + lx;
        const t = tiles[idx] as TileType;
        if (
          t === TileType.DeepOcean ||
          t === TileType.CoastalShoal ||
          t === TileType.Water ||
          t === TileType.Bridge ||
          t === TileType.DirtPath ||
          t === TileType.Snow ||
          t === TileType.FrostedPine
        ) {
          continue;
        }
        // Check 4-neighbors for ocean/shoal adjacency
        let touchesSea = false;
        const dirs = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [dx, dy] of dirs) {
          const nx = lx + dx;
          const ny = ly + dy;
          if (nx < 0 || nx >= CHUNK_SIZE || ny < 0 || ny >= CHUNK_SIZE) continue;
          const nt = tiles[ny * CHUNK_SIZE + nx] as TileType;
          if (nt === TileType.DeepOcean || nt === TileType.CoastalShoal) {
            touchesSea = true;
            break;
          }
        }
        if (touchesSea) {
          const detail = hash2DFloat(this.seed + 881, worldStartX + lx, worldStartY + ly);
          tiles[idx] = detail < 0.14 ? TileType.PalmTree : TileType.Sand;
          sandCount++;
        }
      }
    }

    let biome: BiomeKind = 'plains';
    if (waterCount > total * 0.55) {
      biome = sandCount > 14 ? 'island' : 'ocean';
    } else if (snowCount > total * 0.35) {
      biome = 'snow';
    } else if (rainCount > total * 0.35) {
      biome = 'rainforest';
    } else if (cx === 0 && cy === -1) {
      biome = 'ruins';
    } else if (forestCount > total * 0.14) {
      biome = 'forest';
    }

    const chunk: ChunkData = {
      cx,
      cy,
      tiles,
      traffic,
      elevation,
      moisture,
      temperature,
      fertility,
      aether,
      buildings,
      biome,
      settled: false,
    };

    // Deterministically stamp rare Macro-Landmarks in outer frontier chunks (|cx| + |cy| >= 2)
    const landmark = stampLandmarkIfEligible(chunk, this.seed);
    if (landmark && !this.landmarks.some((l) => l.id === landmark.id)) {
      this.landmarks.push(landmark);
    }

    return chunk;
  }

  getTileAt(tx: number, ty: number): TileType {
    const itx = Math.floor(tx);
    const ity = Math.floor(ty);
    const cx = Math.floor(itx / CHUNK_SIZE);
    const cy = Math.floor(ity / CHUNK_SIZE);
    const chunk = this.getOrCreateChunk(cx, cy);
    const lx = ((itx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const ly = ((ity % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    return chunk.tiles[ly * CHUNK_SIZE + lx] as TileType;
  }

  isWalkable(tx: number, ty: number, canSail = false): boolean {
    const itx = Math.floor(tx);
    const ity = Math.floor(ty);
    if (this.blockedBuildingTiles.has(tileDeltaKey(itx, ity))) {
      return false;
    }
    return isTileWalkable(this.getTileAt(itx, ity), canSail);
  }

  findNearestWalkableTile(
    tx: number,
    ty: number,
    maxRadius = 10,
    canSail = false,
  ): { x: number; y: number } {
    const baseX = Math.floor(tx);
    const baseY = Math.floor(ty);
    if (this.isWalkable(baseX, baseY, canSail)) {
      return { x: baseX + 0.5, y: baseY + 0.5 };
    }
    for (let r = 1; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = baseX + dx;
          const ny = baseY + dy;
          if (this.isWalkable(nx, ny, canSail)) {
            return { x: nx + 0.5, y: ny + 0.5 };
          }
        }
      }
    }
    return { x: 15.5, y: 17.5 };
  }

  getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  getTileDeltas(): Map<string, TileDelta> {
    return this.tileDeltas;
  }

  applyTileDeltas(entries: ReadonlyArray<[string, TileDelta]>): void {
    for (const [key, delta] of entries) {
      const [txStr, tyStr] = key.split(',');
      const tx = Number(txStr);
      const ty = Number(tyStr);
      if (Number.isNaN(tx) || Number.isNaN(ty)) continue;
      this.tileDeltas.set(key, delta);
      const cx = Math.floor(tx / CHUNK_SIZE);
      const cy = Math.floor(ty / CHUNK_SIZE);
      const chunk = this.chunks.get(chunkKey(cx, cy));
      if (chunk) {
        const lx = ((tx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
        const ly = ((ty % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
        const idx = ly * CHUNK_SIZE + lx;
        chunk.tiles[idx] = delta.tile;
        if (delta.traffic !== undefined) chunk.traffic[idx] = delta.traffic;
      }
    }
  }

  getExtraBuildings(): Building[] {
    const out: Building[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.cx === 0 && chunk.cy === 0) continue;
      for (const b of chunk.buildings) out.push(b);
    }
    return out;
  }

  addBuilding(building: Building): void {
    const cx = Math.floor(building.tileX / CHUNK_SIZE);
    const cy = Math.floor(building.tileY / CHUNK_SIZE);
    const chunk = this.getOrCreateChunk(cx, cy);
    if (!chunk.buildings.some((b) => b.id === building.id)) {
      chunk.buildings.push(building);
    }
    this.registerBuildingFootprint(building);
  }

  getChunkTreeDensity(cx: number, cy: number): number {
    const chunk = this.getOrCreateChunk(cx, cy);
    let trees = 0;
    for (let i = 0; i < chunk.tiles.length; i++) {
      const t = chunk.tiles[i] as TileType;
      if (
        t === TileType.Tree ||
        t === TileType.FrostedPine ||
        t === TileType.JungleCanopy ||
        t === TileType.PalmTree
      ) {
        trees += 1;
      } else if (t === TileType.Sapling) {
        trees += 0.5;
      }
    }
    return trees / (CHUNK_SIZE * CHUNK_SIZE);
  }

  setTileDelta(tx: number, ty: number, tile: TileType): void {
    const itx = Math.floor(tx);
    const ity = Math.floor(ty);
    const cx = Math.floor(itx / CHUNK_SIZE);
    const cy = Math.floor(ity / CHUNK_SIZE);
    const chunk = this.getOrCreateChunk(cx, cy);
    const lx = ((itx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const ly = ((ity % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const idx = ly * CHUNK_SIZE + lx;
    chunk.tiles[idx] = tile;
    this.tileDeltas.set(tileDeltaKey(itx, ity), {
      tile,
      traffic: chunk.traffic[idx],
    });
  }

  incrementFootTraffic(tx: number, ty: number): number {
    const itx = Math.floor(tx);
    const ity = Math.floor(ty);
    const cx = Math.floor(itx / CHUNK_SIZE);
    const cy = Math.floor(ity / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cy));
    if (!chunk) return 0;
    const lx = ((itx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const ly = ((ity % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const idx = ly * CHUNK_SIZE + lx;
    if (chunk.traffic[idx] < 65000) {
      chunk.traffic[idx]++;
    }
    return chunk.traffic[idx];
  }

  recordFootTraffic(tx: number, ty: number): void {
    this.incrementFootTraffic(tx, ty);
  }
}
