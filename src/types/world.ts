export const TILE_SIZE = 16;
export const CHUNK_SIZE = 32;

export const enum TileType {
  Grass = 0,
  GrassAlt = 1,
  Flowers = 2,
  DirtPath = 3,
  Cobble = 4,
  Plaza = 5,
  PlazaAccent = 6,
  Water = 7,
  Tree = 8,
  Sapling = 9,
  Ruins = 10,
  ChaosGate = 11,
  VendingTile = 12,
  SpawnPad = 13,
  Bridge = 14,
  Wall = 15,
  Glitch = 16,
  // World Expansion: 5-Axis Biomes, Islands, Maritime & Macro-Landmarks
  DeepOcean = 17,
  CoastalShoal = 18,
  Sand = 19,
  PalmTree = 20,
  Snow = 21,
  FrostedPine = 22,
  RainforestFloor = 23,
  JungleCanopy = 24,
  ExoticHerb = 25,
  Dock = 26,
  WaterTempleFloor = 27,
  ZigguratStone = 28,
  FrozenKeepFloor = 29,
}

export type BiomeKind =
  | 'root_town'
  | 'plains'
  | 'forest'
  | 'ocean'
  | 'island'
  | 'snow'
  | 'rainforest'
  | 'ruins'
  | 'frontier';

export type LandmarkKind =
  | 'water_temple'
  | 'rainforest_ziggurat'
  | 'frozen_keep';

export interface WorldLandmark {
  id: string;
  kind: LandmarkKind;
  name: string;
  cx: number;
  cy: number;
  centerX: number;
  centerY: number;
  minLevel: number;
}

export type BuildingKind =
  | 'cottage'
  | 'shop'
  | 'tavern'
  | 'forge'
  | 'watchtower'
  | 'memorial'
  | 'shrine';

export interface Building {
  id: string;
  kind: BuildingKind;
  /** Top-left tile coordinate in world tile units */
  tileX: number;
  tileY: number;
  /** Width/height in tiles (typically 2x2 or 3x2) */
  widthTiles: number;
  heightTiles: number;
  label?: string;
}

export interface ZoneLabel {
  id: string;
  name: string;
  subtitle: string;
  tileX: number;
  tileY: number;
  kind: 'town' | 'gate' | 'lawn' | 'field' | 'outpost' | 'landmark';
}

export interface TileDelta {
  tile: TileType;
  traffic?: number;
}

export interface ChunkData {
  cx: number;
  cy: number;
  /** Row-major CHUNK_SIZE * CHUNK_SIZE terrain */
  tiles: Uint8Array;
  /** Per-tile foot traffic counter for desire paths */
  traffic: Uint16Array;
  /** 5-axis environmental state (flat CHUNK_SIZE*CHUNK_SIZE float32 arrays, mutated by evolution) */
  elevation?: Float32Array;
  moisture?: Float32Array;
  temperature?: Float32Array;
  fertility?: Float32Array;
  aether?: Float32Array;
  /** Buildings whose anchor lies in this chunk */
  buildings: Building[];
  /** Biome classification */
  biome: BiomeKind;
  /** Whether chunk is inhabited/settled */
  settled: boolean;
}

export function isWaterTile(tile: TileType): boolean {
  return (
    tile === TileType.Water ||
    tile === TileType.DeepOcean ||
    tile === TileType.CoastalShoal
  );
}

export function isTileWalkable(tile: TileType, canSail = false): boolean {
  switch (tile) {
    case TileType.Water:
    case TileType.DeepOcean:
    case TileType.CoastalShoal:
      return canSail;
    case TileType.Tree:
    case TileType.PalmTree:
    case TileType.FrostedPine:
    case TileType.JungleCanopy:
    case TileType.Wall:
    case TileType.Ruins:
      return false;
    default:
      return true;
  }
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function tileDeltaKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}
