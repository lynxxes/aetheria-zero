import {
  CHUNK_SIZE,
  TileType,
  type Building,
  type ChunkData,
  type ZoneLabel,
} from '../types/world';
import { hash2DFloat } from '../core/rng';

export const ROOT_SPAWN_POINTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 8.5, y: 9.5 },
  { x: 9.5, y: 9.5 },
  { x: 15.5, y: 11.5 },
  { x: 16.5, y: 11.5 },
];

export const SOUTH_GATE_LAWN_BOUNDS = {
  minX: 5,
  maxX: 26,
  minY: 25,
  maxY: 31,
};

export const VENDING_LANE_TILES: ReadonlyArray<{ x: number; y: number }> = [
  { x: 5, y: 13 },
  { x: 6, y: 13 },
  { x: 8, y: 13 },
  { x: 9, y: 13 },
  { x: 22, y: 13 },
  { x: 23, y: 13 },
  { x: 25, y: 13 },
  { x: 26, y: 13 },
  { x: 5, y: 16 },
  { x: 6, y: 16 },
  { x: 8, y: 16 },
  { x: 9, y: 16 },
  { x: 22, y: 16 },
  { x: 23, y: 16 },
  { x: 25, y: 16 },
  { x: 26, y: 16 },
];

export const INITIAL_ZONE_LABELS: readonly ZoneLabel[] = [
  {
    id: 'root-town',
    name: 'ROOT TOWN: MAC ANU',
    subtitle: 'Central Hub · Safe Zone',
    tileX: 16,
    tileY: 9.5,
    kind: 'town',
  },
  {
    id: 'chaos-gate',
    name: 'CHAOS GATE',
    subtitle: 'Instance Portal',
    tileX: 16,
    tileY: 16.5,
    kind: 'gate',
  },
  {
    id: 'south-lawn',
    name: 'SOUTH GATE LAWN',
    subtitle: 'Sit-to-Regen Hangout',
    tileX: 16,
    tileY: 28,
    kind: 'lawn',
  },
  {
    id: 'south-meadow',
    name: 'PORING MEADOW',
    subtitle: 'Lv 1–5 · Slimes',
    tileX: 16,
    tileY: 44,
    kind: 'field',
  },
  {
    id: 'east-woods',
    name: 'EAST VERDANT WOODS',
    subtitle: 'Lv 4–10 · Wolves & Goblins',
    tileX: 46,
    tileY: 16,
    kind: 'field',
  },
  {
    id: 'north-ruins',
    name: 'NORTH SUNKEN RUINS',
    subtitle: 'Lv 8–15 · Skeletons',
    tileX: 16,
    tileY: -14,
    kind: 'field',
  },
  {
    id: 'west-steppe',
    name: 'WEST BREEZE STEPPE',
    subtitle: 'Lv 2–8 · Slimes & Wolves',
    tileX: -14,
    tileY: 16,
    kind: 'field',
  },
];

/**
 * Generates the pre-designed Chunk (0,0) Root Town hub:
 * - Cobblestone Plaza with glowing Chaos Gate centerpiece
 * - Designated Vending Lane along the East-West boulevard
 * - Tavern & cyan Login Spawn Pads
 * - Town walls + Watchtowers + grassy South Gate Hangout Lawn
 */
export function generateRootTownChunk(seed: number): ChunkData {
  const tiles = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
  const traffic = new Uint16Array(CHUNK_SIZE * CHUNK_SIZE);

  const set = (x: number, y: number, tile: TileType) => {
    if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= CHUNK_SIZE) return;
    tiles[y * CHUNK_SIZE + x] = tile;
  };

  // 1. Base lush grass with subtle alt variation & wildflowers
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const r = hash2DFloat(seed + 11, x, y);
      if (r < 0.08) set(x, y, TileType.Flowers);
      else if (r < 0.45) set(x, y, TileType.GrassAlt);
      else set(x, y, TileType.Grass);
    }
  }

  // 2. Town courtyard stone fill inside walls (x: 2..29, y: 2..23)
  for (let y = 3; y <= 22; y++) {
    for (let x = 3; x <= 28; x++) {
      // Keep warm inner lawns near cottages & trees, pave streets around them
      const inPlaza = x >= 11 && x <= 20 && y >= 10 && y <= 19;
      if (inPlaza) {
        set(x, y, TileType.Plaza);
      }
    }
  }

  // 3. Cardinal cobblestone boulevards (N/S and E/W)
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 14; x <= 17; x++) {
      if (y <= 25 || (x >= 15 && x <= 16)) {
        set(x, y, y >= 26 ? TileType.DirtPath : TileType.Cobble);
      }
    }
  }
  for (let x = 0; x < CHUNK_SIZE; x++) {
    for (let y = 14; y <= 15; y++) {
      set(x, y, TileType.Cobble);
    }
  }

  // Re-apply central marble plaza over boulevard intersection
  for (let y = 10; y <= 19; y++) {
    for (let x = 11; x <= 20; x++) {
      set(x, y, TileType.Plaza);
    }
  }

  // Decorative plaza border accents + inner Chaos Gate ring
  for (let x = 12; x <= 19; x++) {
    set(x, 10, TileType.PlazaAccent);
    set(x, 19, TileType.PlazaAccent);
  }
  for (let y = 11; y <= 18; y++) {
    set(11, y, TileType.PlazaAccent);
    set(20, y, TileType.PlazaAccent);
  }
  // Ornate Chaos Gate dais (2x2 glowing portal at center)
  for (let y = 13; y <= 16; y++) {
    for (let x = 14; x <= 17; x++) {
      set(x, y, TileType.PlazaAccent);
    }
  }
  set(15, 14, TileType.ChaosGate);
  set(16, 14, TileType.ChaosGate);
  set(15, 15, TileType.ChaosGate);
  set(16, 15, TileType.ChaosGate);

  // 4. Vending Lanes flanking the E-W main road
  for (const pos of VENDING_LANE_TILES) {
    set(pos.x, pos.y, TileType.VendingTile);
  }
  // Connect sidewalks neatly
  for (let x = 4; x <= 10; x++) {
    if (tiles[12 * CHUNK_SIZE + x] !== TileType.VendingTile) {
      set(x, 12, TileType.Cobble);
    }
    if (tiles[17 * CHUNK_SIZE + x] !== TileType.VendingTile) {
      set(x, 17, TileType.Cobble);
    }
  }
  for (let x = 21; x <= 27; x++) {
    if (tiles[12 * CHUNK_SIZE + x] !== TileType.VendingTile) {
      set(x, 12, TileType.Cobble);
    }
    if (tiles[17 * CHUNK_SIZE + x] !== TileType.VendingTile) {
      set(x, 17, TileType.Cobble);
    }
  }

  // 5. Cobble forecourts in front of Tavern & Forge
  for (let y = 8; y <= 12; y++) {
    for (let x = 6; x <= 10; x++) set(x, y, TileType.Cobble);
    for (let x = 21; x <= 25; x++) set(x, y, TileType.Cobble);
  }

  // 6. Glowing Login Spawn Pads (Tavern courtyard + North Plaza entrance)
  set(8, 9, TileType.SpawnPad);
  set(9, 9, TileType.SpawnPad);
  set(15, 11, TileType.SpawnPad);
  set(16, 11, TileType.SpawnPad);

  // 7. Town Perimeter Walls (North/West/East partial walls & South Gate wall)
  for (let x = 2; x <= 29; x++) {
    // North wall with gate opening x=14..17
    if (x < 14 || x > 17) set(x, 2, TileType.Wall);
    // South Gate wall at y=23 with wide gate x=13..18
    if (x < 13 || x > 18) set(x, 23, TileType.Wall);
  }
  for (let y = 2; y <= 23; y++) {
    // West & East walls with gate openings y=13..16
    if (y < 13 || y > 16) {
      set(2, y, TileType.Wall);
      set(29, y, TileType.Wall);
    }
  }

  // 8. South Gate Hangout Lawn (lush grass, wildflowers, scenic edge trees)
  for (let y = 25; y <= 31; y++) {
    for (let x = 3; x <= 28; x++) {
      if (x === 15 || x === 16) continue; // central dirt trail
      const r = hash2DFloat(seed + 99, x, y);
      if (r < 0.14) set(x, y, TileType.Flowers);
      else if (r < 0.5) set(x, y, TileType.GrassAlt);
      else set(x, y, TileType.Grass);
    }
  }
  // Framing shade trees along South Gate lawn flanks & outer corners
  const treeCoords: Array<[number, number]> = [
    [1, 1], [30, 1], [1, 24], [30, 24],
    [3, 26], [4, 29], [2, 30], [28, 26], [27, 29], [29, 30],
    [10, 25], [21, 25], [6, 20], [25, 20],
  ];
  for (const [tx, ty] of treeCoords) {
    set(tx, ty, TileType.Tree);
  }

  // Small reflecting pond on the west side of the South Gate lawn
  set(5, 27, TileType.Water);
  set(6, 27, TileType.Water);
  set(5, 28, TileType.Water);
  set(6, 28, TileType.Water);

  // 9. Root Town Buildings (each 2x2 tiles = 32x32 pixels)
  const buildings: Building[] = [
    { id: 'root-tavern', kind: 'tavern', tileX: 7, tileY: 6, widthTiles: 2, heightTiles: 2, label: 'Silver Cup Tavern' },
    { id: 'root-forge', kind: 'forge', tileX: 22, tileY: 6, widthTiles: 2, heightTiles: 2, label: 'Aether Forge' },
    { id: 'root-cottage-nw', kind: 'cottage', tileX: 4, tileY: 4, widthTiles: 2, heightTiles: 2 },
    { id: 'root-cottage-ne', kind: 'cottage', tileX: 26, tileY: 4, widthTiles: 2, heightTiles: 2 },
    { id: 'root-shop-sw', kind: 'shop', tileX: 4, tileY: 19, widthTiles: 2, heightTiles: 2, label: 'Item Emporium' },
    { id: 'root-shop-se', kind: 'shop', tileX: 26, tileY: 19, widthTiles: 2, heightTiles: 2, label: 'Guild Supply' },
    { id: 'root-tower-sw', kind: 'watchtower', tileX: 11, tileY: 21, widthTiles: 2, heightTiles: 2 },
    { id: 'root-tower-se', kind: 'watchtower', tileX: 19, tileY: 21, widthTiles: 2, heightTiles: 2 },
    { id: 'root-memorial', kind: 'memorial', tileX: 15, tileY: 6, widthTiles: 2, heightTiles: 2, label: 'First Watchers Memorial' },
  ];

  return {
    cx: 0,
    cy: 0,
    tiles,
    traffic,
    buildings,
    biome: 'root_town',
    settled: true,
  };
}
