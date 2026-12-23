import {
  CHUNK_SIZE,
  TileType,
  type ChunkData,
  type LandmarkKind,
  type WorldLandmark,
} from '../types/world';

/**
 * Deterministic Macro-Landmark generator for outer frontier chunks (|cx| + |cy| >= 2).
 * Stamps three rare multi-tile POIs:
 *  - Water Temple (Deep Ocean): Lv. 45+ open-world aquatic raid destination
 *  - Rainforest Ziggurat (Rainforest): High-tier exotic grinding hub
 *  - Frozen Keep (Snow Lands): High-tier Ice Wolf / Frost Golem fortress
 */
export function stampLandmarkIfEligible(
  chunk: ChunkData,
  seed: number,
): WorldLandmark | null {
  const { cx, cy } = chunk;
  const dist = Math.abs(cx) + Math.abs(cy);
  if (dist < 2) return null;

  let kind: LandmarkKind | null = null;
  let name = '';
  let minLevel = 35;

  // Deterministic anchor chunks in ring 2 guarantee every world has all 3 macro-landmarks,
  // plus rare deterministic spawns deeper in the outer frontier.
  if (cx === -2 && cy === 0) {
    kind = 'water_temple';
    name = 'Sunken Water Temple';
    minLevel = 45;
  } else if (cx === 1 && cy === 1) {
    kind = 'rainforest_ziggurat';
    name = 'Rainforest Ziggurat';
    minLevel = 35;
  } else if (cx === 0 && cy === -2) {
    kind = 'frozen_keep';
    name = 'Frozen Keep';
    minLevel = 40;
  } else if (dist >= 3 && ((cx * 73856093 ^ cy * 19349663 ^ seed) & 7) === 0) {
    if (chunk.biome === 'ocean' || chunk.biome === 'island') {
      kind = 'water_temple';
      name = 'Abyssal Water Temple';
      minLevel = 45;
    } else if (chunk.biome === 'rainforest') {
      kind = 'rainforest_ziggurat';
      name = 'Canopy Ziggurat';
      minLevel = 35;
    } else if (chunk.biome === 'snow') {
      kind = 'frozen_keep';
      name = 'Glacier Keep';
      minLevel = 40;
    }
  }

  if (!kind) return null;

  const mid = 16;
  const setLocal = (lx: number, ly: number, tile: TileType) => {
    if (lx < 0 || lx >= CHUNK_SIZE || ly < 0 || ly >= CHUNK_SIZE) return;
    chunk.tiles[ly * CHUNK_SIZE + lx] = tile;
  };

  if (kind === 'water_temple') {
    // Surround with Deep Ocean + Coastal Shoals, then stamp 7x7 sunken cyan-stone sanctuary + docks
    for (let dy = -7; dy <= 7; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        const r = Math.hypot(dx, dy);
        if (r > 6.5) continue;
        setLocal(mid + dx, mid + dy, r > 4.6 ? TileType.DeepOcean : TileType.CoastalShoal);
      }
    }
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        setLocal(mid + dx, mid + dy, TileType.WaterTempleFloor);
      }
    }
    // Corner sanctum pillars + eastern/southern maritime docks
    setLocal(mid - 3, mid - 3, TileType.Ruins);
    setLocal(mid + 3, mid - 3, TileType.Ruins);
    setLocal(mid - 3, mid + 3, TileType.Ruins);
    setLocal(mid + 3, mid + 3, TileType.Ruins);
    setLocal(mid, mid, TileType.ChaosGate); // Sunken resonance core
    setLocal(mid + 4, mid, TileType.Dock);
    setLocal(mid + 5, mid, TileType.Dock);
    setLocal(mid, mid + 4, TileType.Dock);
    chunk.biome = 'ocean';
  } else if (kind === 'rainforest_ziggurat') {
    // 7x7 stepped mossy stone Ziggurat framed by Rainforest Floor & Exotic Herbs
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        setLocal(mid + dx, mid + dy, TileType.RainforestFloor);
      }
    }
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        setLocal(mid + dx, mid + dy, TileType.ZigguratStone);
      }
    }
    setLocal(mid - 4, mid - 2, TileType.ExoticHerb);
    setLocal(mid + 4, mid - 2, TileType.ExoticHerb);
    setLocal(mid - 4, mid + 2, TileType.ExoticHerb);
    setLocal(mid + 4, mid + 2, TileType.ExoticHerb);
    setLocal(mid, mid, TileType.PlazaAccent);
    chunk.biome = 'rainforest';
  } else if (kind === 'frozen_keep') {
    // 7x7 icy fortress in Snow Lands
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        setLocal(mid + dx, mid + dy, TileType.Snow);
      }
    }
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const edge = Math.abs(dx) === 3 || Math.abs(dy) === 3;
        const gate = dy === 3 && Math.abs(dx) <= 1;
        setLocal(
          mid + dx,
          mid + dy,
          edge && !gate ? TileType.Wall : TileType.FrozenKeepFloor,
        );
      }
    }
    chunk.biome = 'snow';
  }

  return {
    id: `landmark-${kind}-${cx}-${cy}`,
    kind,
    name,
    cx,
    cy,
    centerX: cx * CHUNK_SIZE + mid,
    centerY: cy * CHUNK_SIZE + mid,
    minLevel,
  };
}
