import type { Agent } from '../types/agent';
import type { GuildRecord, MarketEntry } from '../types/economy';
import type {
  BossTombstone,
  FrontierOutpost,
  OfflineDigest,
  RetiredLegend,
} from '../types/endgame';
import type { ServerEvent } from '../types/events';
import type { Building, TileDelta, ZoneLabel } from '../types/world';
import type { WorldState } from '../sim/WorldState';

const DB_NAME = 'aetheria_zero_db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const META_KEY = 'meta';
const SLOT_A = 'slot_a';
const SLOT_B = 'slot_b';

type SlotName = typeof SLOT_A | typeof SLOT_B;

export interface ChronicleSnapshot {
  retiredLegends: RetiredLegend[];
  mvpKillLog: WorldState['mvpKillLog'];
  offlineDigests: OfflineDigest[];
  serverEvents: ServerEvent[];
}

export interface WorldSnapshot {
  schemaVersion: 1;
  savedAt: number;
  worldSeed: number;
  simTime: number;
  tileDeltas: Array<[string, TileDelta]>;
  extraBuildings: Building[];
  agents: Agent[];
  marketLedger: MarketEntry[];
  guilds: GuildRecord[];
  chronicle: ChronicleSnapshot;
  outposts: FrontierOutpost[];
  zoneLabels: ZoneLabel[];
  tombstones: BossTombstone[];
  weddingsCount: number;
  totalGoldSunk: number;
  desirePathUpgrades: number;
  biomeEvolutionShifts: number;
}

interface StoredSlotRecord {
  compressed: boolean;
  payload: Uint8Array | string;
  byteLength: number;
  savedAt: number;
}

interface SlotMetaRecord {
  activeSlot: SlotName;
  savedAt: number;
  byteLength: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function compressSnapshot(json: string, savedAt: number): Promise<StoredSlotRecord> {
  if (typeof CompressionStream === 'undefined' || typeof TextEncoder === 'undefined') {
    return { compressed: false, payload: json, byteLength: json.length, savedAt };
  }
  try {
    const encoded = new TextEncoder().encode(json);
    const stream = new Blob([encoded]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = await new Response(stream).arrayBuffer();
    const bytes = new Uint8Array(buf);
    return { compressed: true, payload: bytes, byteLength: bytes.byteLength, savedAt };
  } catch {
    return { compressed: false, payload: json, byteLength: json.length, savedAt };
  }
}

async function decompressSlot(rec: StoredSlotRecord): Promise<string> {
  if (!rec.compressed || typeof rec.payload === 'string') {
    return typeof rec.payload === 'string'
      ? rec.payload
      : new TextDecoder().decode(rec.payload);
  }
  const bytes = new Uint8Array(rec.payload);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export function buildSnapshot(world: WorldState): WorldSnapshot {
  return {
    schemaVersion: 1,
    savedAt: Date.now(),
    worldSeed: world.seed,
    simTime: world.simTime,
    tileDeltas: Array.from(world.chunks.getTileDeltas().entries()),
    extraBuildings: world.chunks.getExtraBuildings(),
    agents: world.agents.slice(0, 1500),
    marketLedger: world.market.getAllEntries(),
    guilds: Array.from(world.guilds.values()),
    chronicle: {
      retiredLegends: world.retiredLegends,
      mvpKillLog: world.mvpKillLog,
      offlineDigests: world.offlineHistory,
      serverEvents: world.serverEvents,
    },
    outposts: world.outposts,
    zoneLabels: world.zoneLabels,
    tombstones: world.tombstones,
    weddingsCount: world.weddingsCount,
    totalGoldSunk: world.totalGoldSunk,
    desirePathUpgrades: world.desirePathUpgrades,
    biomeEvolutionShifts: world.biomeEvolutionShifts,
  };
}

/**
 * Dual-Slot Atomic IndexedDB Write:
 * 1. Read `meta` to determine inactive slot (`slot_a` vs `slot_b`).
 * 2. Compress JSON via TextEncoder + native CompressionStream('gzip').
 * 3. Write compressed payload to the inactive slot.
 * 4. Read back and verify the inactive slot is intact before flipping `meta.activeSlot`.
 */
export async function saveWorldSnapshot(world: WorldState): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const snap = buildSnapshot(world);
    const record = await compressSnapshot(JSON.stringify(snap), snap.savedAt);
    const db = await openDb();
    try {
      const meta = await idbGet<SlotMetaRecord>(db, META_KEY);
      const targetSlot: SlotName = meta?.activeSlot === SLOT_A ? SLOT_B : SLOT_A;

      // Write inactive slot
      await idbPut(db, targetSlot, record);

      // Verify inactive slot read-back before atomic meta flip
      const verified = await idbGet<StoredSlotRecord>(db, targetSlot);
      if (verified && verified.byteLength === record.byteLength && verified.savedAt === record.savedAt) {
        const nextMeta: SlotMetaRecord = {
          activeSlot: targetSlot,
          savedAt: record.savedAt,
          byteLength: record.byteLength,
        };
        await idbPut(db, META_KEY, nextMeta);
      }
    } finally {
      db.close();
    }
  } catch {
    // Graceful no-op if storage quota or restricted browsing blocks IndexedDB
  }
}

async function tryParseSlot(db: IDBDatabase, slot: SlotName): Promise<WorldSnapshot | null> {
  const rec = await idbGet<StoredSlotRecord>(db, slot);
  if (!rec) return null;
  const json = await decompressSlot(rec);
  const parsed = JSON.parse(json) as WorldSnapshot;
  if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.agents)) {
    return null;
  }
  return parsed;
}

/**
 * Loads the latest valid WorldSnapshot from `meta.activeSlot`, falling back
 * to the alternate slot if the active slot fails integrity decompression.
 */
export async function loadWorldSnapshot(): Promise<WorldSnapshot | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    try {
      const meta = await idbGet<SlotMetaRecord>(db, META_KEY);
      const primary: SlotName = meta?.activeSlot === SLOT_B ? SLOT_B : SLOT_A;
      const fallback: SlotName = primary === SLOT_A ? SLOT_B : SLOT_A;

      try {
        const snap = await tryParseSlot(db, primary);
        if (snap) return snap;
      } catch {
        // Fall through to backup slot
      }

      try {
        return await tryParseSlot(db, fallback);
      } catch {
        return null;
      }
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/**
 * Hydrates a fresh WorldState from a saved dual-slot snapshot and validates
 * all restored agents onto walkable tiles.
 */
export function hydrateWorldFromSnapshot(
  world: WorldState,
  snap: WorldSnapshot,
): void {
  world.simTime = snap.simTime;
  world.weddingsCount = snap.weddingsCount ?? 0;
  world.totalGoldSunk = snap.totalGoldSunk ?? 0;
  world.desirePathUpgrades = snap.desirePathUpgrades ?? 0;
  world.biomeEvolutionShifts = snap.biomeEvolutionShifts ?? 0;

  world.chunks.applyTileDeltas(snap.tileDeltas ?? []);
  for (const b of snap.extraBuildings ?? []) {
    world.chunks.addBuilding(b);
  }

  world.market.restoreEntries(snap.marketLedger ?? []);

  world.guilds.clear();
  for (const g of snap.guilds ?? []) {
    world.guilds.set(g.name, g);
  }

  const chron = snap.chronicle;
  world.retiredLegends.length = 0;
  world.retiredLegends.push(...(chron?.retiredLegends ?? []));

  world.mvpKillLog.length = 0;
  world.mvpKillLog.push(...(chron?.mvpKillLog ?? []));

  world.offlineHistory.length = 0;
  world.offlineHistory.push(...(chron?.offlineDigests ?? []).slice(0, 12));

  world.serverEvents.length = 0;
  world.serverEvents.push(...(chron?.serverEvents ?? []).slice(0, 30));

  world.outposts.length = 0;
  world.outposts.push(...(snap.outposts ?? []));

  if (snap.zoneLabels && snap.zoneLabels.length > 0) {
    world.zoneLabels.length = 0;
    world.zoneLabels.push(...snap.zoneLabels);
  }
  world.syncLandmarkZoneLabels();

  world.tombstones.length = 0;
  for (const t of snap.tombstones ?? []) {
    if (t.expiresAt > world.simTime) world.tombstones.push(t);
  }

  world.agents.length = 0;
  for (const raw of snap.agents.slice(0, 1500)) {
    const a: Agent = {
      ...raw,
      inBoat: false,
      activity:
        raw.activity === 'in_dungeon' ||
        raw.activity === 'dungeon_gathering' ||
        raw.activity === 'wedding' ||
        raw.activity === 'vending'
          ? 'wandering'
          : raw.activity,
      dungeonId: null,
      targetMonsterId: null,
      targetVendorId: null,
      wasOffScreen: false,
      nextAiAt: world.simTime + world.rng.range(0.5, 2.5),
      lastStatTickAt: world.simTime,
      nextChatAt: world.simTime + world.rng.range(4, 16),
      emote: null,
      emoteTimer: 0,
    };
    if (!world.chunks.isWalkable(a.x, a.y, false)) {
      const safe = world.chunks.findNearestWalkableTile(a.x, a.y, 10, false);
      a.x = safe.x;
      a.y = safe.y;
    }
    a.targetX = a.x;
    a.targetY = a.y;
    world.agents.push(a);
  }
}
