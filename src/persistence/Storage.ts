import type { Agent } from '../types/agent';
import type { GuildRecord, MarketEntry } from '../types/economy';
import type {
  BossTombstone,
  FrontierOutpost,
  OfflineDigest,
  RetiredLegend,
} from '../types/endgame';
import type { ServerEvent } from '../types/events';
import type {
  GuildBanner,
  NamedRelic,
  OutlawBounty,
  WatcherWatchlist,
} from '../types/expansion';
import type { Building, TileDelta, ZoneLabel } from '../types/world';
import type { WorldState } from '../sim/WorldState';

const DB_NAME = 'aetheria_zero_db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const META_KEY = 'meta';
const SLOT_A = 'slot_a';
const SLOT_B = 'slot_b';

export const CURRENT_SCHEMA_VERSION = 2;

type SlotName = typeof SLOT_A | typeof SLOT_B;

export interface ChronicleSnapshot {
  retiredLegends: RetiredLegend[];
  mvpKillLog: WorldState['mvpKillLog'];
  offlineDigests: OfflineDigest[];
  serverEvents: ServerEvent[];
}

export interface WorldSnapshot {
  schemaVersion: 2;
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
  // Expansion 1.1 (Schema v2) fields
  relics: NamedRelic[];
  bounties: OutlawBounty[];
  guildBanners: GuildBanner[];
  watchlist: WatcherWatchlist;
  timeOfDay: number;
  syncLocalClock?: boolean;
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

export interface LoadSnapshotResult {
  snapshot: WorldSnapshot;
  migratedFromV1: boolean;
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

/**
 * Lossless v1 -> v2 Schema Migration.
 * Preserves 100% of existing world state and backfills Expansion 1.1 fields.
 */
export function migrateSnapshot(raw: unknown): LoadSnapshotResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.agents)) return null;

  const ver = obj.schemaVersion;
  if (ver === 1) {
    const migrated: WorldSnapshot = {
      ...(obj as unknown as Omit<WorldSnapshot, 'schemaVersion' | 'relics' | 'bounties' | 'guildBanners' | 'watchlist' | 'timeOfDay'>),
      schemaVersion: 2,
      relics: [],
      bounties: [],
      guildBanners: [],
      watchlist: { agents: [], coords: [] },
      timeOfDay: 0.35,
      syncLocalClock: false,
    };
    return { snapshot: migrated, migratedFromV1: true };
  }

  if (ver === 2) {
    const snap = obj as unknown as WorldSnapshot;
    snap.relics = Array.isArray(snap.relics) ? snap.relics : [];
    snap.bounties = Array.isArray(snap.bounties) ? snap.bounties : [];
    snap.guildBanners = Array.isArray(snap.guildBanners) ? snap.guildBanners : [];
    snap.watchlist = snap.watchlist ?? { agents: [], coords: [] };
    snap.watchlist.agents = Array.isArray(snap.watchlist.agents) ? snap.watchlist.agents.slice(0, 5) : [];
    snap.watchlist.coords = Array.isArray(snap.watchlist.coords) ? snap.watchlist.coords.slice(0, 5) : [];
    snap.timeOfDay = typeof snap.timeOfDay === 'number' && Number.isFinite(snap.timeOfDay)
      ? ((snap.timeOfDay % 1) + 1) % 1
      : 0.35;
    return { snapshot: snap, migratedFromV1: false };
  }

  return null;
}

export function buildSnapshot(world: WorldState): WorldSnapshot {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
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
    relics: world.relics,
    bounties: world.bounties,
    guildBanners: world.guildBanners,
    watchlist: {
      agents: [...world.watchlist.agents].slice(0, 5),
      coords: [...world.watchlist.coords].slice(0, 5),
    },
    timeOfDay: world.timeOfDay,
    syncLocalClock: world.syncLocalClock,
  };
}

export async function saveWorldSnapshot(world: WorldState): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const snap = buildSnapshot(world);
    const record = await compressSnapshot(JSON.stringify(snap), snap.savedAt);
    const db = await openDb();
    try {
      const meta = await idbGet<SlotMetaRecord>(db, META_KEY);
      const targetSlot: SlotName = meta?.activeSlot === SLOT_A ? SLOT_B : SLOT_A;

      await idbPut(db, targetSlot, record);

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

async function tryParseSlot(db: IDBDatabase, slot: SlotName): Promise<LoadSnapshotResult | null> {
  const rec = await idbGet<StoredSlotRecord>(db, slot);
  if (!rec) return null;
  const json = await decompressSlot(rec);
  const parsed = JSON.parse(json) as unknown;
  return migrateSnapshot(parsed);
}

export async function loadWorldSnapshot(): Promise<LoadSnapshotResult | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    try {
      const meta = await idbGet<SlotMetaRecord>(db, META_KEY);
      const primary: SlotName = meta?.activeSlot === SLOT_B ? SLOT_B : SLOT_A;
      const fallback: SlotName = primary === SLOT_A ? SLOT_B : SLOT_A;

      try {
        const res = await tryParseSlot(db, primary);
        if (res) return res;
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

export function hydrateWorldFromSnapshot(
  world: WorldState,
  snap: WorldSnapshot,
  migratedFromV1 = false,
): void {
  world.simTime = snap.simTime;
  world.weddingsCount = snap.weddingsCount ?? 0;
  world.totalGoldSunk = snap.totalGoldSunk ?? 0;
  world.desirePathUpgrades = snap.desirePathUpgrades ?? 0;
  world.biomeEvolutionShifts = snap.biomeEvolutionShifts ?? 0;
  world.timeOfDay = snap.timeOfDay ?? 0.35;
  world.syncLocalClock = Boolean(snap.syncLocalClock);
  world.migratedFromV1 = migratedFromV1;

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

  world.relics.length = 0;
  world.relics.push(...(snap.relics ?? []));

  world.bounties.length = 0;
  world.bounties.push(...(snap.bounties ?? []));

  world.guildBanners.length = 0;
  world.guildBanners.push(...(snap.guildBanners ?? []));

  world.watchlist = {
    agents: [...(snap.watchlist?.agents ?? [])].slice(0, 5),
    coords: [...(snap.watchlist?.coords ?? [])].slice(0, 5),
  };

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
        raw.activity === 'vending' ||
        raw.activity === 'skirmish'
          ? 'wandering'
          : raw.activity,
      dungeonId: null,
      targetMonsterId: null,
      targetVendorId: null,
      targetOutlawId: null,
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

  // Ensure existing v1 saves get ~1.5% hidden rogue trait assigned cleanly if none exist yet
  if (migratedFromV1 && !world.agents.some((a) => a.isRogue)) {
    const grinders = world.agents.filter((a) => a.archetype === 'Grinder');
    const count = Math.max(1, Math.round(grinders.length * 0.015));
    for (let i = 0; i < count && i < grinders.length; i++) {
      grinders[i].isRogue = true;
    }
  }
}
