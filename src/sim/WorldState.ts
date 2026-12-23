import { SeededRng } from '../core/rng';
import { SpatialHash } from '../core/SpatialHash';
import type { Agent, EmoteType, Monster } from '../types/agent';
import {
  MASTER_ITEMS,
  MASTER_ITEM_IDS,
  type ActiveWedding,
  type GuildRecord,
  type ItemId,
  type MarketEntry,
  type VendingStall,
} from '../types/economy';
import type {
  BossTombstone,
  DungeonInstance,
  FrontierAnomaly,
  FrontierOutpost,
  MvpBoss,
  OfflineDigest,
  RetiredLegend,
} from '../types/endgame';
import type {
  GuildBanner,
  NamedRelic,
  OutlawBounty,
  WatcherWatchlist,
  WatchlistToastEvent,
} from '../types/expansion';
import type {
  EventHighlight,
  FloatingNumber,
  LightBeamVfx,
  LootBeam,
  ServerEvent,
  ServerEventCategory,
  SpeechBubble,
} from '../types/events';
import type { ZoneLabel } from '../types/world';
import { ChunkManager } from '../world/ChunkManager';
import { INITIAL_ZONE_LABELS } from '../world/RootTownGen';

export interface ViewportTileBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const EMOTE_DURATION = 2.5;
export const MAX_SIMULTANEOUS_BUBBLES = 4;
export const MAX_TICKER_EVENTS = 30;

/**
 * Central Regional Market Ledger tracking dynamic supply-based prices
 * using the clamped supply/demand formula.
 */
export class MarketLedger {
  readonly entries = new Map<ItemId, MarketEntry>();

  constructor(rng: SeededRng) {
    for (const id of MASTER_ITEM_IDS) {
      const def = MASTER_ITEMS[id];
      const initialStock = Math.max(
        1,
        Math.round(def.targetStock * rng.range(0.75, 1.3)),
      );
      const entry: MarketEntry = {
        itemId: id,
        currentStock: initialStock,
        targetStock: def.targetStock,
        basePrice: def.basePrice,
        currentPrice: def.basePrice,
        lastDelta: 0,
        totalTraded: 0,
      };
      this.recomputePrice(entry);
      this.entries.set(id, entry);
    }
  }

  private recomputePrice(entry: MarketEntry): void {
    const prev = entry.currentPrice;
    const raw = entry.basePrice * (entry.targetStock / Math.max(1, entry.currentStock));
    const minP = entry.basePrice * 0.5;
    const maxP = entry.basePrice * 2.5;
    const clamped = Math.max(minP, Math.min(maxP, raw));
    entry.currentPrice = Math.max(1, Math.round(clamped));
    if (entry.currentPrice > prev) entry.lastDelta = 1;
    else if (entry.currentPrice < prev) entry.lastDelta = -1;
  }

  getPrice(itemId: ItemId): number {
    return this.entries.get(itemId)?.currentPrice ?? MASTER_ITEMS[itemId].basePrice;
  }

  getEntry(itemId: ItemId): MarketEntry {
    return this.entries.get(itemId)!;
  }

  recordSupplyDelta(itemId: ItemId, delta: number, isTrade = false): number {
    const entry = this.entries.get(itemId);
    if (!entry) return MASTER_ITEMS[itemId].basePrice;
    entry.currentStock = Math.max(1, Math.min(entry.targetStock * 4, entry.currentStock + delta));
    if (isTrade) entry.totalTraded += Math.abs(delta);
    this.recomputePrice(entry);
    return entry.currentPrice;
  }

  getAllEntries(): MarketEntry[] {
    return Array.from(this.entries.values());
  }

  restoreEntries(saved: readonly MarketEntry[]): void {
    for (const e of saved) {
      if (this.entries.has(e.itemId)) {
        this.entries.set(e.itemId, { ...e });
      }
    }
  }
}

/**
 * Central serializable state container for AETHERIA: ZERO.
 * Contains zero DOM/Canvas references so simulation stays strictly decoupled.
 */
export class WorldState {
  readonly seed: number;
  readonly rng: SeededRng;
  readonly chunks: ChunkManager;
  readonly market: MarketLedger;

  readonly agents: Agent[] = [];
  readonly monsters: Monster[] = [];
  readonly agentHash = new SpatialHash<Agent>(4);
  readonly monsterHash = new SpatialHash<Monster>(4);

  /** Active vending stalls indexed by owner agent ID */
  readonly vendingStalls = new Map<string, VendingStall>();
  /** Registered Guilds indexed by Guild name */
  readonly guilds = new Map<string, GuildRecord>();
  /** Active Plaza Wedding ceremony (at most one at a time) */
  activeWedding: ActiveWedding | null = null;
  weddingsCount = 0;
  totalGoldSunk = 0;

  /** Phase 3 & 4: Chaos Gate dungeons, MVP Boss, Tombstones, Legacy, Outposts, Anomalies, Offline Digests */
  readonly activeDungeons: DungeonInstance[] = [];
  activeMvpBoss: MvpBoss | null = null;
  readonly tombstones: BossTombstone[] = [];
  selectedTombstoneId: string | null = null;
  readonly retiredLegends: RetiredLegend[] = [];
  readonly mvpKillLog: Array<{
    bossName: string;
    bossLevel: number;
    slayerHandle: string;
    slayerGuild: string | null;
    killedAt: number;
  }> = [];
  readonly outposts: FrontierOutpost[] = [];
  readonly anomalies: FrontierAnomaly[] = [];
  readonly offlineHistory: OfflineDigest[] = [];
  selectedAnomalyId: string | null = null;
  selectedLegendId: string | null = null;
  pendingAnomalyRipple = false;
  desirePathUpgrades = 0;
  biomeEvolutionShifts = 0;

  /** Expansion 1.1: Day/Night cycle, Named Relics, Bounties, Guild Banners & Watchlist */
  timeOfDay = 0.35; // 0.0 Midnight -> 0.25 Dawn -> 0.5 Noon -> 0.75 Dusk
  syncLocalClock = false;
  migratedFromV1 = false;
  readonly relics: NamedRelic[] = [];
  readonly bounties: OutlawBounty[] = [];
  readonly guildBanners: GuildBanner[] = [];
  watchlist: WatcherWatchlist = { agents: [], coords: [] };
  readonly pendingWatchlistToasts: WatchlistToastEvent[] = [];
  private nextToastId = 1;

  readonly floatingNumbers: FloatingNumber[] = [];
  readonly lootBeams: LootBeam[] = [];
  readonly lightBeams: LightBeamVfx[] = [];
  readonly speechBubbles: SpeechBubble[] = [];
  readonly serverEvents: ServerEvent[] = [];
  readonly zoneLabels: ZoneLabel[] = [...INITIAL_ZONE_LABELS];

  /** Highlight beacon spawned when Watcher clicks a Server Ticker event */
  eventHighlight: EventHighlight | null = null;

  /** Recent offline handle for authentic South Gate chatter ("Did {target} just log off?") */
  lastLoggedOutHandle = 'Kite_99';

  simTime = 0;
  private nextVfxId = 1;
  private nextEventId = 1;

  /** Camera viewport in tile units, updated by renderer for off-screen LOD AI */
  viewportBounds: ViewportTileBounds = {
    minX: -12,
    maxX: 44,
    minY: -12,
    maxY: 44,
  };

  /** Currently followed agent ID (strictly read-only Watcher selection) */
  selectedAgentId: string | null = null;

  /** Diagnostic metrics surfaced in HUD */
  lastAiEvaluations = 0;
  activeOnScreenAgents = 0;
  activeOffScreenAgents = 0;

  constructor(seed = 20020815) {
    this.seed = seed;
    this.rng = new SeededRng(seed);
    this.chunks = new ChunkManager(seed);
    this.market = new MarketLedger(this.rng);
    this.syncLandmarkZoneLabels();
  }

  syncLandmarkZoneLabels(): void {
    for (const lm of this.chunks.landmarks) {
      if (this.zoneLabels.some((z) => z.id === lm.id)) continue;
      const sub =
        lm.kind === 'water_temple'
          ? `Lv.${lm.minLevel}+ Aquatic Raid`
          : lm.kind === 'rainforest_ziggurat'
            ? `Lv.${lm.minLevel}+ Rainforest Hub`
            : `Lv.${lm.minLevel}+ Frozen Fortress`;
      this.zoneLabels.push({
        id: lm.id,
        name: lm.name.toUpperCase(),
        subtitle: sub,
        tileX: lm.centerX,
        tileY: lm.centerY,
        kind: 'landmark',
      });
    }
  }

  getAgentById(id: string | null): Agent | null {
    if (!id) return null;
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i].id === id) return this.agents[i];
    }
    return null;
  }

  getMonsterById(id: string | null): Monster | null {
    if (!id) return null;
    for (let i = 0; i < this.monsters.length; i++) {
      if (this.monsters[i].id === id) return this.monsters[i];
    }
    return null;
  }

  getOnlineAgentCount(): number {
    let count = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i].online) count++;
    }
    return count;
  }

  isInsideViewport(x: number, y: number, padTiles = 5): boolean {
    const v = this.viewportBounds;
    return (
      x >= v.minX - padTiles &&
      x <= v.maxX + padTiles &&
      y >= v.minY - padTiles &&
      y <= v.maxY + padTiles
    );
  }

  rebuildSpatialHashes(): void {
    this.agentHash.rebuild(
      this.agents,
      (a) => a.online && a.activity !== 'offline' && a.activity !== 'in_dungeon',
    );
    this.monsterHash.rebuild(this.monsters, (m) => m.alive);
  }

  triggerEmote(agent: Agent, emote: EmoteType): void {
    agent.emote = emote;
    agent.emoteTimer = EMOTE_DURATION;
  }

  getRelicById(id: string | null | undefined): NamedRelic | null {
    if (!id) return null;
    for (let i = 0; i < this.relics.length; i++) {
      if (this.relics[i].id === id) return this.relics[i];
    }
    return null;
  }

  notifyWatchlistMilestone(agentId: string, handle: string, message: string): void {
    if (!this.watchlist.agents.includes(agentId)) return;
    this.pendingWatchlistToasts.push({
      id: this.nextToastId++,
      agentHandle: handle,
      message,
    });
    if (this.pendingWatchlistToasts.length > 8) {
      this.pendingWatchlistToasts.shift();
    }
  }

  pushMemory(agent: Agent, text: string): void {
    agent.memory.unshift({ time: this.simTime, text });
    if (agent.memory.length > 10) {
      agent.memory.length = 10;
    }
  }

  /**
   * Appends a major server event to the rolling 30-entry Server Ticker buffer.
   */
  recordEvent(
    text: string,
    tileX: number,
    tileY: number,
    category: ServerEventCategory,
  ): void {
    this.serverEvents.unshift({
      id: this.nextEventId++,
      timestamp: this.simTime,
      text,
      tileX,
      tileY,
      category,
    });
    if (this.serverEvents.length > MAX_TICKER_EVENTS) {
      this.serverEvents.length = MAX_TICKER_EVENTS;
    }
  }

  setEventHighlight(x: number, y: number, label: string, color = '#38d9f5'): void {
    this.eventHighlight = {
      x,
      y,
      label,
      color,
      age: 0,
      duration: 3.0,
    };
  }

  /**
   * Emits a town speech bubble strictly if inside viewport and under global cap of 4.
   */
  spawnSpeechBubble(agent: Agent, text: string, rumor = false): boolean {
    if (!this.isInsideViewport(agent.x, agent.y, 1)) return false;
    if (this.speechBubbles.length >= MAX_SIMULTANEOUS_BUBBLES) return false;
    // Prevent duplicate bubble on the same agent
    for (let i = 0; i < this.speechBubbles.length; i++) {
      if (this.speechBubbles[i].agentId === agent.id) return false;
    }
    this.speechBubbles.push({
      id: this.nextVfxId++,
      agentId: agent.id,
      text,
      age: 0,
      duration: 4.6,
      rumor,
    });
    agent.nextChatAt = this.simTime + this.rng.range(12, 25);
    return true;
  }

  spawnFloatingNumber(
    x: number,
    y: number,
    text: string,
    color: string,
    critical = false,
  ): void {
    if (!this.isInsideViewport(x, y, 2)) return;
    if (this.floatingNumbers.length > 140) {
      this.floatingNumbers.shift();
    }
    this.floatingNumbers.push({
      id: this.nextVfxId++,
      x,
      y,
      vy: critical ? -1.4 : -1.0,
      text,
      color,
      age: 0,
      duration: critical ? 1.15 : 0.85,
      critical,
    });
  }

  spawnLootBeam(
    x: number,
    y: number,
    label: string,
    rarity: LootBeam['rarity'],
  ): void {
    if (!this.isInsideViewport(x, y, 4)) return;
    const color =
      rarity === 'epic' ? '#f5c242' : rarity === 'rare' ? '#38d9f5' : '#eaf0fa';
    if (this.lootBeams.length > 45) {
      this.lootBeams.shift();
    }
    this.lootBeams.push({
      id: this.nextVfxId++,
      x,
      y,
      label,
      color,
      rarity,
      age: 0,
      duration: rarity === 'common' ? 3.2 : 5.4,
    });
  }

  spawnLightBeam(x: number, y: number, kind: LightBeamVfx['kind']): void {
    if (!this.isInsideViewport(x, y, 6)) return;
    this.lightBeams.push({
      id: this.nextVfxId++,
      x,
      y,
      kind,
      age: 0,
      duration: kind === 'levelup' || kind === 'wedding' ? 1.25 : 1.35,
    });
  }

  updateVfx(dt: number): void {
    for (let i = this.floatingNumbers.length - 1; i >= 0; i--) {
      const f = this.floatingNumbers[i];
      f.age += dt;
      f.y += f.vy * dt;
      f.vy *= 0.96;
      if (f.age >= f.duration) this.floatingNumbers.splice(i, 1);
    }

    for (let i = this.lootBeams.length - 1; i >= 0; i--) {
      const b = this.lootBeams[i];
      b.age += dt;
      if (b.age >= b.duration) this.lootBeams.splice(i, 1);
    }

    for (let i = this.lightBeams.length - 1; i >= 0; i--) {
      const b = this.lightBeams[i];
      b.age += dt;
      if (b.age >= b.duration) this.lightBeams.splice(i, 1);
    }

    for (let i = this.speechBubbles.length - 1; i >= 0; i--) {
      const s = this.speechBubbles[i];
      s.age += dt;
      const owner = this.getAgentById(s.agentId);
      if (
        s.age >= s.duration ||
        !owner ||
        !owner.online ||
        !this.isInsideViewport(owner.x, owner.y, 2)
      ) {
        this.speechBubbles.splice(i, 1);
      }
    }

    if (this.eventHighlight) {
      this.eventHighlight.age += dt;
      if (this.eventHighlight.age >= this.eventHighlight.duration) {
        this.eventHighlight = null;
      }
    }
  }
}
