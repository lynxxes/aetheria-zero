import { MASTER_ITEM_IDS } from '../types/economy';
import type { OfflineDigest } from '../types/endgame';
import { CHUNK_SIZE, TileType } from '../types/world';
import {
  deriveStats,
  promoteAgentIfEligible,
  spawnFreshNovice,
  xpRequiredForLevel,
} from '../sim/AgentFactory';
import { advancePetCombatTick } from '../sim/EndgameSystem';
import {
  handleRelicSuccessionOnRetirement,
  registerNamedRelic,
} from '../sim/RelicSystem';
import type { WorldState } from '../sim/WorldState';
import { recordDesirePathStep } from '../world/DesirePaths';
import {
  MAX_POPULATION_CAP,
  type PioneerExpansion,
} from '../world/PioneerExpansion';

const MIN_OFFLINE_SEC = 60; // Skip catch-up if rawDeltaSec < 60s
const MAX_OFFLINE_SEC = 259200; // 72-hour cap
const MACRO_TICK_SEC = 600; // 10-minute discrete macro-ticks (max 432)

const FORGE_RATES: Record<number, number> = {
  0: 1.0,
  1: 1.0,
  2: 1.0,
  3: 1.0,
  4: 0.65,
  5: 0.4,
  6: 0.2,
};

const BOSS_NAMES = [
  'Sovereign Slime',
  'Fenrir Prime',
  'Obsidian Golem',
  'Dread Archlich',
] as const;

const DUNGEON_NAMES = [
  'Hidden Verdant Crypt',
  'Shattered Gilded Spire',
  'Forgotten Ashen Labyrinth',
  'Silent Gilded Sanctuary',
  'Corrupted Abyssal Citadel',
] as const;

/**
 * Offline Δt Macro-Simulation Engine.
 *
 * - Skips catch-up if rawDeltaSec < 60s.
 * - Clamps effectiveDeltaSec to [0, 259200] (72h cap).
 * - Discretizes into 10-minute macro-ticks (max 432 ticks) using world.rng:
 *   1. Archetype-weighted XP/gold progression, Lv 10/40 promotions, +15 Tamer pet ticks
 *   2. 5% market stock mean-reversion toward targetStock + 15% Town Forge upgrades (gold > 300)
 *   3. World events: Chaos Gate (20%), Plaza Weddings (2%), MVP Boss kills (8%), Lv.99 Retirement (5%)
 *   4. Trade-corridor desire paths + Pioneer Outpost expansion with >=20% tree conservation
 * - Validates every agent onto a walkable tile before returning control to the 60 FPS loop.
 */
export function runOfflineCatchUp(
  world: WorldState,
  pioneer: PioneerExpansion,
  rawDeltaSec: number,
): OfflineDigest | null {
  if (rawDeltaSec < MIN_OFFLINE_SEC) {
    world.simTime += Math.max(0, rawDeltaSec);
    return null;
  }

  const effectiveDeltaSec = Math.min(Math.max(rawDeltaSec, 0), MAX_OFFLINE_SEC);
  const tickCount = Math.max(1, Math.min(432, Math.floor(effectiveDeltaSec / MACRO_TICK_SEC)));
  world.simTime += effectiveDeltaSec;

  let levelsGained = 0;
  let promotions = 0;
  let goldEarned = 0;
  let marriages = 0;
  let guildsFounded = 0;
  let outpostsFounded = 0;
  let mvpKills = 0;
  let legendsRetired = 0;
  let dungeonClears = 0;
  let forgeMilestones = 0;
  const highlights: string[] = [];

  for (let t = 0; t < tickCount; t++) {
    // 1. AGENT PROGRESSION (Archetype-weighted XP, Gold, Promotions, Pet Evolution)
    for (let i = 0; i < world.agents.length; i++) {
      const a = world.agents[i];
      let xpGain = 0;
      let goldGain = 0;

      if (a.archetype === 'Grinder' || a.archetype === 'Tamer') {
        xpGain = Math.round((12 + a.level * 1.4) * world.rng.range(0.8, 1.25));
        goldGain = Math.round((8 + a.level * 0.9) * world.rng.range(0.7, 1.3));
      } else if (a.archetype === 'Merchant' || a.archetype === 'Crafter') {
        xpGain = Math.round(6 + a.level * 0.7);
        goldGain = Math.round(16 + a.level * 1.3);
      } else {
        xpGain = Math.round(8 + a.level * 0.9);
        goldGain = Math.round(6 + a.level * 0.6);
      }

      a.xp += xpGain;
      a.gold += goldGain;
      goldEarned += goldGain;

      const prevClass = a.agentClass;
      const prevLevel = a.level;
      while (a.xp >= a.xpToNext && a.level < 99) {
        a.xp -= a.xpToNext;
        a.level++;
        a.xpToNext = xpRequiredForLevel(a.level);
        levelsGained++;
      }

      // Class promotion milestones (Lv 10 novice job change / Lv 40 veteran mastery bonus)
      if (a.agentClass === 'Novice' && a.level >= 10) {
        promoteAgentIfEligible(world, a);
        if (a.agentClass !== prevClass) promotions++;
      } else if (prevLevel < 40 && a.level >= 40) {
        a.gear.tier = Math.max(a.gear.tier, 2);
        promotions++;
      }

      // Active Tamers advance pet evolution by +15 combat ticks per macro-tick
      if (a.pet && (a.archetype === 'Tamer' || a.agentClass === 'Tamer')) {
        advancePetCombatTick(world, a, 15);
      }

      // 2b. Town Forge gold sink roll: gold > 300 -> 15% chance per macro-tick
      if (a.gold > 300 && a.gear.plus < 7 && world.rng.chance(0.15)) {
        const cost = 50 * (a.gear.plus + 1);
        if (a.gold >= cost) {
          a.gold -= cost;
          world.totalGoldSunk += cost;
          const rate = FORGE_RATES[a.gear.plus] ?? 0.2;
          if (world.rng.chance(rate)) {
            a.gear.plus++;
            if (a.gear.plus >= 6) {
              forgeMilestones++;
              if (highlights.length < 6) {
                highlights.push(`${a.handle} forged a +${a.gear.plus} ${a.gear.weapon}!`);
              }
            }
            if (a.gear.plus === 7) {
              const relic = registerNamedRelic(
                world,
                a,
                'custom_weapon',
                a.gear.weapon,
                7,
                `Forged to +7 offline by ${a.handle}`,
              );
              if (highlights.length < 6) {
                highlights.push(`${a.handle} birthed Named Relic [${relic.title}]!`);
              }
            }
          } else if (a.gear.plus >= 4) {
            a.gear.plus = 0;
          }
        }
      }

      const stats = deriveStats(
        a.level,
        a.agentClass,
        a.gear,
        a.pet?.stage === 'adult',
        a.hasRoyalCrown,
      );
      a.maxHp = stats.maxHp;
      a.hp = stats.maxHp;
      a.atk = stats.atk;
      a.def = stats.def;
    }

    // 2a. ECONOMY MEAN-REVERSION: drift every item's stock 5% back toward targetStock
    for (const id of MASTER_ITEM_IDS) {
      const entry = world.market.getEntry(id);
      const diff = entry.targetStock - entry.currentStock;
      if (Math.abs(diff) >= 0.5) {
        const step = diff > 0 ? Math.max(1, Math.round(diff * 0.05)) : Math.min(-1, Math.round(diff * 0.05));
        world.market.recordSupplyDelta(id, step, false);
      }
    }

    // 3. PROBABILISTIC MACRO WORLD EVENTS
    // 3a. Chaos Gate Clear / Wipe (20% chance per tick)
    if (world.rng.chance(0.2)) {
      const dName = world.rng.pick(DUNGEON_NAMES);
      const cleared = world.rng.chance(0.72);
      if (cleared) dungeonClears++;
      if (t === tickCount - 1) {
        world.recordEvent(
          cleared ? `Party cleared [${dName}]!` : `Party wiped inside [${dName}].`,
          16,
          15,
          'dungeon',
        );
      }
    }

    // 3b. Plaza Wedding (2% chance per tick if eligible unmarried pair exists)
    if (world.rng.chance(0.02)) {
      const singles = world.agents.filter((a) => !a.spouseId && a.gold >= 500);
      if (singles.length >= 2) {
        const pA = world.rng.pick(singles);
        const pB = singles.find((s) => s.id !== pA.id);
        if (pB) {
          pA.gold -= 500;
          pB.gold -= 500;
          world.totalGoldSunk += 1000;
          pA.spouseId = pB.id;
          pA.spouseHandle = pB.handle;
          pB.spouseId = pA.id;
          pB.spouseHandle = pA.handle;
          world.weddingsCount++;
          marriages++;
          if (highlights.length < 6) {
            highlights.push(`${pA.handle} & ${pB.handle} wed in Mac Anu Plaza.`);
          }
          world.recordEvent(`Plaza Wedding: ${pA.handle} & ${pB.handle} wed!`, 16, 17.5, 'wedding');
        }
      }
    }

    // 3c. MVP Boss Kill (8% chance per tick)
    if (world.rng.chance(0.08)) {
      const topFighters = world.agents.filter((a) => a.level >= 18);
      if (topFighters.length > 0) {
        const slayer = world.rng.pick(topFighters);
        const bossName = world.rng.pick(BOSS_NAMES);
        slayer.mvpKills++;
        slayer.gold += 320;
        goldEarned += 320;
        mvpKills++;
        world.mvpKillLog.unshift({
          bossName,
          bossLevel: bossName === 'Sovereign Slime' ? 25 : bossName === 'Fenrir Prime' ? 45 : bossName === 'Obsidian Golem' ? 65 : 85,
          slayerHandle: slayer.handle,
          slayerGuild: slayer.guildTag,
          killedAt: world.simTime,
        });
        if (world.mvpKillLog.length > 40) world.mvpKillLog.length = 40;
        if (highlights.length < 6) {
          highlights.push(`${slayer.handle} defeated MVP [${bossName}]!`);
        }
      }
    }

    // 3d. Lv.99 Legacy Retirement (5% chance per tick per Lv.99 agent)
    for (let i = world.agents.length - 1; i >= 0; i--) {
      const vet = world.agents[i];
      if (vet.level >= 99 && world.rng.chance(0.05)) {
        const slotX = 12 + (world.retiredLegends.length % 4) * 2;
        const slotY = 8;
        const legend = {
          id: `legend-${world.retiredLegends.length + 1}`,
          handle: vet.handle,
          agentClass: vet.agentClass,
          guildTag: vet.guildTag,
          mvpKills: Math.max(1, vet.mvpKills),
          retiredAt: world.simTime,
          form: (vet.archetype === 'Merchant' ? 'shopkeeper' : 'statue') as 'statue' | 'shopkeeper',
          tileX: slotX,
          tileY: slotY,
          epitaph: `Lv.99 ${vet.agentClass} · ${Math.max(1, vet.mvpKills)} MVP Kills`,
        };
        world.retiredLegends.push(legend);
        handleRelicSuccessionOnRetirement(world, vet, legend);
        world.chunks.setTileDelta(slotX, slotY, TileType.PlazaAccent);
        world.agents.splice(i, 1);
        spawnFreshNovice(world, 8.5, 9.5);
        legendsRetired++;
        if (highlights.length < 6) {
          highlights.push(`Lv.99 ${vet.handle} retired as a Root Town Memorial Statue.`);
        }
        world.recordEvent(
          `LEGEND RETIRED: Lv.99 ${vet.handle} immortalized!`,
          slotX + 0.5,
          slotY + 0.5,
          'legacy',
        );
      }
    }

    // 4a. Desire Path traffic increments along trade corridors
    const corridorX = 14 + (t % 4);
    const corridorY = 26 + ((t * 2) % 6);
    for (let s = 0; s < 4; s++) {
      const up = recordDesirePathStep(world.chunks, corridorX, corridorY);
      if (up) world.desirePathUpgrades++;
    }

    // 4b. Pioneer Frontier Expansion (stamp 1-2 outposts & 5-10 settlers up to 1,500 cap)
    const cap = pioneer.getPopulationCap(world);
    if (
      outpostsFounded < 2 &&
      world.agents.length < MAX_POPULATION_CAP &&
      world.agents.length >= cap * 0.88 &&
      world.rng.chance(0.18)
    ) {
      const pioneers = world.agents.filter((a) => a.archetype === 'Pioneer' || a.wanderlust > 0.7);
      const ring: Array<[number, number]> = [
        [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2], [-2, 0], [0, -2],
        [2, 1], [-2, 1], [1, 2], [-1, 2],
      ];
      const nextChunk = ring.find(
        ([cx, cy]) => !world.outposts.some((op) => op.cx === cx && op.cy === cy),
      );
      if (pioneers.length > 0 && nextChunk) {
        const p = world.rng.pick(pioneers);
        const [cx, cy] = nextChunk;
        world.chunks.getOrCreateChunk(cx, cy);
        const spot = world.chunks.findNearestWalkableTile(
          cx * CHUNK_SIZE + 16,
          cy * CHUNK_SIZE + 16,
          10,
          false,
        );
        p.x = spot.x;
        p.y = spot.y;
        p.pioneerChunkKey = `${cx},${cy}`;
        pioneer.completePioneerWork(world, p);
        outpostsFounded++;
        const newest = world.outposts[world.outposts.length - 1];
        if (newest && highlights.length < 6) {
          highlights.push(`Pioneer ${p.handle} founded Frontier Outpost [${newest.name}].`);
        }
      }
    }
  }

  // WALKABLE RE-ENTRY: Validate every agent's (x, y) onto a walkable tile before live render
  for (let i = 0; i < world.agents.length; i++) {
    const a = world.agents[i];
    if (!world.chunks.isWalkable(a.x, a.y, false)) {
      const safe = world.chunks.findNearestWalkableTile(a.x, a.y, 10, false);
      a.x = safe.x;
      a.y = safe.y;
    }
    a.targetX = a.x;
    a.targetY = a.y;
    a.inBoat = false;
  }

  if (highlights.length === 0) {
    highlights.push(
      `${dungeonClears} Chaos Gate expeditions cleared and ${forgeMilestones} high-tier gear forges succeeded.`,
    );
  }

  const digest: OfflineDigest = {
    computedAt: Date.now(),
    elapsedSec: Math.round(effectiveDeltaSec),
    levelsGained,
    promotions,
    goldEarned,
    marriages,
    guildsFounded,
    outpostsFounded,
    mvpKills,
    legendsRetired,
    highlights: highlights.slice(0, 5),
  };

  world.offlineHistory.unshift(digest);
  if (world.offlineHistory.length > 10) world.offlineHistory.length = 10;

  return digest;
}

export function formatElapsedDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}
