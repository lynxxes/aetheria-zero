import type { Agent } from '../types/agent';
import { MASTER_ITEMS, type ItemId } from '../types/economy';
import type {
  BossTombstone,
  MvpBoss,
  MvpBossId,
  RetiredLegend,
} from '../types/endgame';
import { CHUNK_SIZE } from '../types/world';
import { ROOT_SPAWN_POINTS } from '../world/RootTownGen';
import { deriveStats, spawnFreshNovice } from './AgentFactory';
import type { CombatSystem } from './CombatSystem';
import { addItemToInventory } from './EconomySystem';
import {
  handleRelicSuccessionOnRetirement,
  recordRelicBossSlay,
  registerNamedRelic,
} from './RelicSystem';
import type { WorldState } from './WorldState';

interface BossBlueprint {
  bossId: MvpBossId;
  name: string;
  level: number;
  maxHp: number;
  atk: number;
  chunks: ReadonlyArray<{ cx: number; cy: number; zoneName: string }>;
  signatureDropId: MvpBoss['signatureDropId'];
}

const MVP_ROSTER: readonly BossBlueprint[] = [
  {
    bossId: 'sovereign_slime',
    name: 'Sovereign Slime',
    level: 25,
    maxHp: 980,
    atk: 26,
    chunks: [
      { cx: 0, cy: 1, zoneName: 'Poring Meadow' },
      { cx: -1, cy: 0, zoneName: 'West Breeze Steppe' },
    ],
    signatureDropId: 'royal_jelly_crown',
  },
  {
    bossId: 'fenrir_prime',
    name: 'Fenrir Prime',
    level: 45,
    maxHp: 2100,
    atk: 46,
    chunks: [
      { cx: 1, cy: 0, zoneName: 'East Verdant Woods' },
      { cx: 1, cy: 1, zoneName: 'Deep Forest' },
    ],
    signatureDropId: 'fang_of_fenrir',
  },
  {
    bossId: 'obsidian_golem',
    name: 'Obsidian Golem',
    level: 65,
    maxHp: 3600,
    atk: 68,
    chunks: [
      { cx: 2, cy: 0, zoneName: 'Rocky Frontier' },
      { cx: -1, cy: -1, zoneName: 'Rocky Frontier' },
    ],
    signatureDropId: 'golem_core',
  },
  {
    bossId: 'dread_archlich',
    name: 'Dread Archlich',
    level: 85,
    maxHp: 5400,
    atk: 92,
    chunks: [
      { cx: 0, cy: -1, zoneName: 'North Sunken Ruins' },
      { cx: 0, cy: -2, zoneName: 'Outer Ruins' },
    ],
    signatureDropId: 'lich_phylactery',
  },
];

const TOMBSTONE_LIFETIME_SEC = 600; // 10 minutes
const RETIREMENT_PLAZA_SLOTS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 12, y: 8 },
  { x: 19, y: 8 },
  { x: 12, y: 20 },
  { x: 19, y: 20 },
  { x: 10, y: 11 },
  { x: 21, y: 11 },
];

/**
 * Advances tethered Pet combat ticks and handles Egg -> Hatchling -> Adult evolution.
 * Adult pets (401+ ticks) provide a passive +10% stat boost.
 */
export function advancePetCombatTick(world: WorldState, agent: Agent, ticks = 1): void {
  if (!agent.pet) return;
  agent.pet.combatTicks += ticks;

  const prev = agent.pet.stage;
  if (agent.pet.combatTicks > 400) {
    agent.pet.stage = 'adult';
  } else if (agent.pet.combatTicks > 100) {
    agent.pet.stage = 'hatchling';
  }

  if (agent.pet.stage !== prev) {
    const stats = deriveStats(
      agent.level,
      agent.agentClass,
      agent.gear,
      agent.pet.stage === 'adult',
      agent.hasRoyalCrown,
    );
    agent.maxHp = stats.maxHp;
    agent.hp = Math.min(agent.maxHp, agent.hp + 20);
    agent.atk = stats.atk;
    agent.def = stats.def;

    world.triggerEmote(agent, 'lv');
    world.spawnFloatingNumber(
      agent.x,
      agent.y - 0.85,
      agent.pet.stage === 'adult' ? `${agent.pet.name} ADULT (+10%)!` : `${agent.pet.name} HATCHED!`,
      '#ffb8de',
      true,
    );
    world.pushMemory(
      agent,
      `Pet ${agent.pet.name} evolved to ${agent.pet.stage}${agent.pet.stage === 'adult' ? ' (+10% stats)' : ''}!`,
    );
  }
}

/**
 * Manages MVP Field Boss spawns (1 active at a time, 4-8 min cooldown),
 * party convergence, 10-minute clickable Tombstones, and Level 99 Legacy Turnover.
 */
export class EndgameSystem {
  private readonly combat: CombatSystem;
  /** First MVP boss spawns shortly after boot for live visibility; thereafter 4-8 min cooldown */
  private bossSpawnCooldown = 11.0;
  private retireCheckTimer = 18.0;
  private nextBossUid = 1;
  private nextTombId = 1;

  constructor(combat: CombatSystem) {
    this.combat = combat;
  }

  update(world: WorldState, dt: number): void {
    // 1. Expire old Tombstones (10 min lifetime)
    for (let i = world.tombstones.length - 1; i >= 0; i--) {
      if (world.simTime >= world.tombstones[i].expiresAt) {
        if (world.selectedTombstoneId === world.tombstones[i].id) {
          world.selectedTombstoneId = null;
        }
        world.tombstones.splice(i, 1);
      }
    }

    // 2. Manage single active MVP Field Boss
    if (world.activeMvpBoss && world.activeMvpBoss.alive) {
      this.updateActiveBoss(world, world.activeMvpBoss, dt);
    } else {
      this.bossSpawnCooldown -= dt;
      if (this.bossSpawnCooldown <= 0) {
        this.spawnMvpBoss(world);
      }
    }

    // 3. Periodic Level-99 Legacy Turnover check
    this.retireCheckTimer -= dt;
    if (this.retireCheckTimer <= 0) {
      this.retireCheckTimer = world.rng.range(20, 34);
      this.tryRetireLegend(world);
    }
  }

  private spawnMvpBoss(world: WorldState): void {
    // Pick a boss matched to top active player levels (preferring Sovereign Slime early)
    const maxLevel = world.agents.reduce((m, a) => Math.max(m, a.level), 1);
    const eligible = MVP_ROSTER.filter((b) => b.level <= maxLevel + 12);
    const blueprint =
      this.nextBossUid === 1
        ? MVP_ROSTER[0]
        : world.rng.pick(eligible.length > 0 ? eligible : [MVP_ROSTER[0]]);

    const loc = world.rng.pick(blueprint.chunks);
    world.chunks.getOrCreateChunk(loc.cx, loc.cy);

    const rawX = loc.cx * CHUNK_SIZE + world.rng.range(8, 24);
    const rawY = loc.cy * CHUNK_SIZE + world.rng.range(8, 24);
    const safe = world.chunks.findNearestWalkableTile(rawX, rawY, 10);

    const boss: MvpBoss = {
      id: `mvp-${this.nextBossUid++}`,
      bossId: blueprint.bossId,
      name: blueprint.name,
      level: blueprint.level,
      zoneName: loc.zoneName,
      x: safe.x,
      y: safe.y,
      homeX: safe.x,
      homeY: safe.y,
      hp: blueprint.maxHp,
      maxHp: blueprint.maxHp,
      atk: blueprint.atk,
      facing: 1,
      walkPhase: 0,
      attackCooldown: 0,
      bumpOffsetX: 0,
      bumpOffsetY: 0,
      hitFlash: 0,
      signatureDropId: blueprint.signatureDropId,
      attackerIds: [],
      spawnedAt: world.simTime,
      alive: true,
    };

    world.activeMvpBoss = boss;
    world.recordEvent(
      `MVP ALERT: [${boss.name}] appeared in [${boss.zoneName}]!`,
      boss.x,
      boss.y,
      'mvp',
    );

    // Rally idle Grinders & Adventurers within ±15 levels of the boss
    let rallied = 0;
    for (const a of world.agents) {
      if (!a.online || a.dungeonId || a.activity === 'wedding' || a.activity === 'vending') continue;
      const withinBand = Math.abs(a.level - boss.level) <= 15 || a.level >= boss.level - 15;
      if (!withinBand) continue;
      if (a.archetype !== 'Grinder' && a.archetype !== 'Tamer' && a.agentClass !== 'Acolyte' && !world.rng.chance(0.25)) {
        continue;
      }
      if (rallied >= 14) break;
      a.activity = 'boss_hunt';
      a.targetMonsterId = null;
      a.targetX = boss.x + world.rng.range(-1.4, 1.4);
      a.targetY = boss.y + world.rng.range(-1.4, 1.4);
      a.objectiveText = `Converging on MVP ${boss.name} (${boss.zoneName})`;
      world.triggerEmote(a, 'bang');
      world.pushMemory(a, `Rallied to hunt MVP Boss ${boss.name} in ${boss.zoneName}`);
      rallied++;
    }
  }

  private updateActiveBoss(world: WorldState, boss: MvpBoss, dt: number): void {
    if (boss.hitFlash > 0) boss.hitFlash = Math.max(0, boss.hitFlash - dt * 4);
    boss.bumpOffsetX *= Math.pow(0.001, dt);
    boss.bumpOffsetY *= Math.pow(0.001, dt);
    if (boss.attackCooldown > 0) boss.attackCooldown = Math.max(0, boss.attackCooldown - dt);
    boss.walkPhase += dt * 3;

    // Boss strikes nearest nearby challenger
    const nearbyHunters = world.agentHash.queryRadius(
      boss.x,
      boss.y,
      2.6,
      (a) => a.online && a.activity === 'boss_hunt',
    );

    if (nearbyHunters.length > 0 && boss.attackCooldown <= 0) {
      boss.attackCooldown = 1.6;
      const target = world.rng.pick(nearbyHunters);
      const dx = target.x - boss.x;
      const dy = target.y - boss.y;
      const dist = Math.max(0.01, Math.hypot(dx, dy));
      boss.facing = dx >= 0 ? 1 : -1;
      boss.bumpOffsetX = (dx / dist) * 0.35;
      boss.bumpOffsetY = (dy / dist) * 0.35;

      const dmg = Math.max(3, Math.round(boss.atk * world.rng.range(0.85, 1.15) - target.def * 0.5));
      target.hp = Math.max(0, target.hp - dmg);
      target.hitFlash = 1.0;
      world.spawnFloatingNumber(target.x, target.y - 0.6, `-${dmg}`, '#ff6b7a');

      if (target.hp <= 0) {
        const pad = world.rng.pick(ROOT_SPAWN_POINTS);
        const safe = world.chunks.findNearestWalkableTile(pad.x, pad.y, 4);
        target.x = safe.x;
        target.y = safe.y;
        target.hp = Math.max(12, Math.round(target.maxHp * 0.4));
        target.activity = 'returning';
        target.objectiveText = `KO'd by ${boss.name} — recovering`;
        world.triggerEmote(target, 'swt');
        world.spawnLightBeam(safe.x, safe.y, 'login');
      }
    }
  }

  /** Called by AIScheduler when a boss_hunt agent is within strike range of the active MVP Boss */
  agentStrikeBoss(world: WorldState, agent: Agent, boss: MvpBoss): void {
    if (!boss.alive || agent.attackCooldown > 0) return;

    const dx = boss.x - agent.x;
    const dy = boss.y - agent.y;
    const dist = Math.max(0.01, Math.hypot(dx, dy));

    agent.facing = dx >= 0 ? 1 : -1;
    agent.attackCooldown = agent.agentClass === 'Mage' ? 1.1 : 0.85;
    agent.bumpOffsetX = (dx / dist) * 0.38;
    agent.bumpOffsetY = (dy / dist) * 0.38;

    const isCrit = world.rng.chance(0.18);
    const dmg = Math.max(
      4,
      Math.round(agent.atk * world.rng.range(0.9, 1.2) * (isCrit ? 1.6 : 1.0)),
    );

    boss.hp = Math.max(0, boss.hp - dmg);
    boss.hitFlash = 1.0;
    if (!boss.attackerIds.includes(agent.id)) {
      boss.attackerIds.push(agent.id);
    }

    advancePetCombatTick(world, agent, 2);

    world.spawnFloatingNumber(
      boss.x + world.rng.range(-0.35, 0.35),
      boss.y - 0.85,
      isCrit ? `${dmg}!` : `${dmg}`,
      isCrit ? '#fff08a' : '#a6f6ff',
      isCrit,
    );

    if (boss.hp <= 0) {
      this.handleBossDefeated(world, agent, boss);
    }
  }

  private handleBossDefeated(world: WorldState, slayer: Agent, boss: MvpBoss): void {
    boss.alive = false;
    world.activeMvpBoss = null;
    // Next MVP Boss spawns on strict 4-8 minute cooldown (240-480 seconds)
    this.bossSpawnCooldown = world.rng.range(240, 480);

    // Spawn 16x16 clickable Tombstone for 10 minutes
    const tombstone: BossTombstone = {
      id: `tomb-${this.nextTombId++}`,
      bossName: boss.name,
      bossLevel: boss.level,
      slayerHandle: slayer.handle,
      slayerGuild: slayer.guildTag,
      killedAt: world.simTime,
      expiresAt: world.simTime + TOMBSTONE_LIFETIME_SEC,
      x: boss.x,
      y: boss.y,
    };
    world.tombstones.push(tombstone);
    world.mvpKillLog.unshift({
      bossName: boss.name,
      bossLevel: boss.level,
      slayerHandle: slayer.handle,
      slayerGuild: slayer.guildTag,
      killedAt: world.simTime,
    });
    if (world.mvpKillLog.length > 40) world.mvpKillLog.length = 40;

    // Signature Drop (15% chance) -> Gold Epic Loot Beam
    let droppedSignature = false;
    if (world.rng.chance(0.15)) {
      droppedSignature = true;
      const dropId: ItemId = boss.signatureDropId;
      const def = MASTER_ITEMS[dropId];
      addItemToInventory(slayer, dropId, 1, 0);
      world.market.recordSupplyDelta(dropId, 1, false);
      world.spawnLootBeam(boss.x, boss.y, def.name, 'epic');

      // Apply legendary equipment or +20% HP Royal Jelly Crown directly
      if (dropId === 'royal_jelly_crown') {
        slayer.hasRoyalCrown = true;
      } else if (dropId === 'fang_of_fenrir') {
        slayer.gear.weapon = def.name;
        slayer.gear.tier = 3;
      } else if (dropId === 'golem_core') {
        slayer.gear.armor = def.name;
        slayer.gear.tier = 3;
      }
      const stats = deriveStats(
        slayer.level,
        slayer.agentClass,
        slayer.gear,
        slayer.pet?.stage === 'adult',
        slayer.hasRoyalCrown,
      );
      slayer.maxHp = stats.maxHp;
      slayer.hp = stats.maxHp;
      slayer.atk = stats.atk;
      slayer.def = stats.def;

      world.pushMemory(slayer, `Claimed MVP Signature Drop [${def.name}]!`);
      world.recordEvent(
        `${slayer.handle} claimed MVP drop [${def.name}]!`,
        boss.x,
        boss.y,
        'loot',
      );
      registerNamedRelic(
        world,
        slayer,
        dropId,
        def.name,
        0,
        `Dropped from Lv.${boss.level} MVP ${boss.name} by ${slayer.handle}`,
      );
    }

    // Reward all participating hunters & release boss_hunt state
    for (const a of world.agents) {
      if (boss.attackerIds.includes(a.id)) {
        a.mvpKills++;
        recordRelicBossSlay(world, a, boss.name);
        const xpGain = 220 + boss.level * 18;
        const goldGain = 140 + boss.level * 10;
        a.xp += xpGain;
        a.gold += goldGain;
        world.triggerEmote(a, 'gg');
        world.pushMemory(a, `Helped defeat MVP ${boss.name} (+${xpGain} XP)`);
        this.combat.checkLevelUp(world, a);

        // Rare chance to receive a Pet Egg from MVP victory if agent has no pet
        if (!a.pet && world.rng.chance(0.22)) {
          a.pet = {
            species: world.rng.pick(['Poring', 'Lunatic', 'Peco', 'Imp']),
            stage: 'egg',
            name: world.rng.pick(['Lumi', 'Pipo', 'Kuro', 'Mochi', 'Echo']),
            combatTicks: 0,
            x: a.x - 0.8,
            y: a.y + 0.2,
          };
          world.pushMemory(a, `Obtained a Pet Egg (${a.pet.name}) from ${boss.name}!`);
        }
      }
      if (a.activity === 'boss_hunt') {
        a.activity = 'wandering';
        a.objectiveText = `Returning from ${boss.name} battle`;
      }
    }

    world.spawnLightBeam(boss.x, boss.y, 'levelup');
    const guildStr = slayer.guildTag ? ` <${slayer.guildTag}>` : '';
    world.recordEvent(
      `MVP SLAIN: ${slayer.handle}${guildStr} defeated ${boss.name}${droppedSignature ? ' (+RARE DROP!)' : ''}!`,
      boss.x,
      boss.y,
      'mvp',
    );
  }

  /**
   * Level 99 + >=1 MVP kill Legacy Turnover:
   * Retires a veteran into a permanent Root Town Memorial Statue or Veteran Shopkeeper,
   * records them in the Server Chronicle, and spawns a fresh Level 1 Novice at the Tavern.
   */
  private tryRetireLegend(world: WorldState): void {
    const eligible = world.agents.filter(
      (a) =>
        a.online &&
        a.level >= 99 &&
        a.mvpKills >= 1 &&
        !a.dungeonId &&
        a.id !== world.selectedAgentId,
    );
    if (eligible.length === 0) return;

    const veteran = world.rng.pick(eligible);
    if (!world.rng.chance(0.38)) return;

    const slot =
      RETIREMENT_PLAZA_SLOTS[world.retiredLegends.length % RETIREMENT_PLAZA_SLOTS.length];
    const form: RetiredLegend['form'] =
      veteran.archetype === 'Merchant' ? 'shopkeeper' : 'statue';

    const legend: RetiredLegend = {
      id: `legend-${world.retiredLegends.length + 1}`,
      handle: veteran.handle,
      agentClass: veteran.agentClass,
      guildTag: veteran.guildTag,
      mvpKills: veteran.mvpKills,
      retiredAt: world.simTime,
      form,
      tileX: slot.x,
      tileY: slot.y,
      epitaph: `Lv.99 ${veteran.agentClass} · ${veteran.mvpKills} MVP Kill${veteran.mvpKills > 1 ? 's' : ''}`,
    };

    world.retiredLegends.push(legend);
    handleRelicSuccessionOnRetirement(world, veteran, legend);
    world.vendingStalls.delete(veteran.id);

    // Remove retired veteran from active agent roster
    const idx = world.agents.findIndex((a) => a.id === veteran.id);
    if (idx !== -1) {
      world.agents.splice(idx, 1);
    }

    world.spawnLightBeam(slot.x + 0.5, slot.y + 0.5, 'levelup');
    world.recordEvent(
      `LEGEND RETIRED: Lv.99 ${veteran.handle} immortalized in Root Town!`,
      slot.x + 0.5,
      slot.y + 0.5,
      'legacy',
    );
    world.notifyWatchlistMilestone(
      veteran.id,
      veteran.handle,
      `Retired at Lv.99 as a Root Town ${form === 'statue' ? 'Memorial Statue' : 'Veteran Shopkeeper'}!`,
    );

    // Spawn a fresh Level 1 Novice at the Tavern to keep the economy moving
    spawnFreshNovice(world, 8.5, 9.5);
  }
}
