import type { Agent } from '../types/agent';
import type { ItemId } from '../types/economy';
import type {
  DungeonInstance,
  DungeonLocale,
  DungeonPrefix,
  DungeonTheme,
} from '../types/endgame';
import { SOUTH_GATE_LAWN_BOUNDS } from '../world/RootTownGen';
import type { CombatSystem } from './CombatSystem';
import { addItemToInventory } from './EconomySystem';
import type { WorldState } from './WorldState';

export const CHAOS_GATE_CENTER = { x: 16, y: 15 };
export const MAX_ACTIVE_DUNGEONS = 3;

const PREFIXES: Record<
  DungeonPrefix,
  { diff: number; goldMult: number; xpMult: number; rareBonus: number; stealthBonus: number; anomalyRisk: boolean }
> = {
  Hidden: { diff: 1.0, goldMult: 1.1, xpMult: 1.0, rareBonus: 0, stealthBonus: 0, anomalyRisk: false },
  Forgotten: { diff: 1.2, goldMult: 1.0, xpMult: 1.15, rareBonus: 0, stealthBonus: 0, anomalyRisk: false },
  Shattered: { diff: 1.5, goldMult: 1.0, xpMult: 1.0, rareBonus: 0.25, stealthBonus: 0, anomalyRisk: false },
  Silent: { diff: 1.1, goldMult: 1.0, xpMult: 1.0, rareBonus: 0, stealthBonus: 16, anomalyRisk: false },
  Corrupted: { diff: 1.8, goldMult: 1.15, xpMult: 1.2, rareBonus: 0.2, stealthBonus: 0, anomalyRisk: true },
};

const THEMES: Record<DungeonTheme, { goldMult: number; hazardNote: string }> = {
  Verdant: { goldMult: 1.0, hazardNote: 'venomous slimes' },
  Ashen: { goldMult: 1.0, hazardNote: 'ashen skeletons' },
  Abyssal: { goldMult: 1.0, hazardNote: 'abyssal guardians' },
  Gilded: { goldMult: 2.0, hazardNote: 'gilded vaults' },
  Frozen: { goldMult: 1.0, hazardNote: 'frost wolves' },
};

const LOCALES: readonly DungeonLocale[] = [
  'Crypt',
  'Spire',
  'Labyrinth',
  'Sanctuary',
  'Citadel',
];

const PREFIX_KEYS = Object.keys(PREFIXES) as DungeonPrefix[];
const THEME_KEYS = Object.keys(THEMES) as DungeonTheme[];

/**
 * Chaos Gate 3-Word Dungeon Generator & Instance Resolver.
 * - Forms 3-4 agent parties (Lv 10+, prioritizing an Acolyte) near Root Town plaza.
 * - Caps simultaneous active dungeon parties at 3 so the plaza stays bustling.
 * - Dissolves party in cyan beams for 45-90s simulated runs, then resolves Clear/Wipe.
 */
export class DungeonSystem {
  private recruitTimer = 8.0;
  private nextDungeonId = 1;
  private readonly combat: CombatSystem;

  constructor(combat: CombatSystem) {
    this.combat = combat;
  }

  update(world: WorldState, dt: number): void {
    // 1. Progress active dungeon instances
    for (let i = world.activeDungeons.length - 1; i >= 0; i--) {
      const d = world.activeDungeons[i];
      if (d.state === 'gathering') {
        this.updateGathering(world, d, i);
      } else {
        if (world.simTime - d.startedAt >= d.duration) {
          this.resolveDungeon(world, d);
          world.activeDungeons.splice(i, 1);
        }
      }
    }

    // 2. Periodically recruit a new Chaos Gate party if under Plaza Guard cap (3)
    this.recruitTimer -= dt;
    if (this.recruitTimer <= 0) {
      this.recruitTimer = world.rng.range(14, 24);
      if (world.activeDungeons.length < MAX_ACTIVE_DUNGEONS) {
        this.tryRecruitParty(world);
      }
    }
  }

  private tryRecruitParty(world: WorldState): void {
    // Eligible Level 10+ idle/wandering/sitting agents near Root Town
    const candidates = world.agents.filter(
      (a) =>
        a.online &&
        a.level >= 10 &&
        !a.dungeonId &&
        (a.activity === 'wandering' ||
          a.activity === 'idle' ||
          a.activity === 'sitting' ||
          a.activity === 'hunting') &&
        Math.hypot(a.x - CHAOS_GATE_CENTER.x, a.y - CHAOS_GATE_CENTER.y) <= 26,
    );

    if (candidates.length < 3) return;

    const partySize = candidates.length >= 4 && world.rng.chance(0.6) ? 4 : 3;
    const members: Agent[] = [];

    // Prioritize including at least one Acolyte
    const acolyteIdx = candidates.findIndex((a) => a.agentClass === 'Acolyte');
    if (acolyteIdx !== -1) {
      members.push(candidates.splice(acolyteIdx, 1)[0]);
    }

    while (members.length < partySize && candidates.length > 0) {
      const idx = Math.floor(world.rng.next() * candidates.length);
      members.push(candidates.splice(idx, 1)[0]);
    }

    if (members.length < 3) return;

    const prefix = world.rng.pick(PREFIX_KEYS);
    const theme = world.rng.pick(THEME_KEYS);
    const locale = world.rng.pick(LOCALES);
    const name = `${prefix} ${theme} ${locale}`;
    const avgLevel =
      members.reduce((sum, m) => sum + m.level, 0) / members.length;

    const dungeon: DungeonInstance = {
      id: `dng-${this.nextDungeonId++}`,
      name,
      prefix,
      theme,
      locale,
      memberIds: members.map((m) => m.id),
      state: 'gathering',
      startedAt: world.simTime,
      duration: world.rng.range(45, 90),
      difficultyMult: PREFIXES[prefix].diff,
      avgLevel,
    };

    world.activeDungeons.push(dungeon);

    for (const m of members) {
      m.dungeonId = dungeon.id;
      m.activity = 'dungeon_gathering';
      m.targetMonsterId = null;
      m.targetX = CHAOS_GATE_CENTER.x + world.rng.range(-0.6, 0.6);
      m.targetY = CHAOS_GATE_CENTER.y + world.rng.range(-0.6, 0.6);
      m.objectiveText = `Entering Chaos Gate [${name}]`;
      world.triggerEmote(m, 'swords');
      world.pushMemory(m, `Joined Chaos Gate party for [${name}]`);
    }
  }

  private updateGathering(world: WorldState, d: DungeonInstance, idx: number): void {
    const members = d.memberIds
      .map((id) => world.getAgentById(id))
      .filter((a): a is Agent => Boolean(a && a.online && a.dungeonId === d.id));

    if (members.length < 2) {
      // Abort disbanded gathering
      for (const m of members) {
        m.dungeonId = null;
        m.activity = 'wandering';
      }
      world.activeDungeons.splice(idx, 1);
      return;
    }

    const arrivedCount = members.filter(
      (m) => Math.hypot(m.x - CHAOS_GATE_CENTER.x, m.y - CHAOS_GATE_CENTER.y) <= 1.8,
    ).length;

    // Enter once everyone arrives (or after 16s timeout so slow stragglers warp in)
    if (arrivedCount >= members.length || world.simTime - d.startedAt >= 16) {
      d.state = 'running';
      d.startedAt = world.simTime;
      for (const m of members) {
        world.spawnLightBeam(CHAOS_GATE_CENTER.x, CHAOS_GATE_CENTER.y, 'login');
        m.x = CHAOS_GATE_CENTER.x;
        m.y = CHAOS_GATE_CENTER.y;
        m.activity = 'in_dungeon';
        m.objectiveText = `Inside [${d.name}] (${THEMES[d.theme].hazardNote})`;
        // If watcher was following this agent, keep card readable while inside instance
      }
    }
  }

  private resolveDungeon(world: WorldState, d: DungeonInstance): void {
    const members = d.memberIds
      .map((id) => world.getAgentById(id))
      .filter((a): a is Agent => Boolean(a));

    if (members.length === 0) return;

    const pMod = PREFIXES[d.prefix];
    const tMod = THEMES[d.theme];
    const hasAcolyte = members.some((m) => m.agentClass === 'Acolyte');

    // Resolution Math: partyPower vs dungeonRating
    let partyPower = pMod.stealthBonus + (hasAcolyte ? 24 : 0);
    for (const m of members) {
      partyPower += m.level + m.gear.tier * 4 + m.gear.plus * 1.5;
    }
    const dungeonRating = d.avgLevel * members.length * 1.12 * d.difficultyMult;
    const roll = partyPower * world.rng.range(0.84, 1.18);
    const cleared = roll >= dungeonRating;

    // Build mutual affinity among dungeon party members
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i];
        const b = members[j];
        a.affinity[b.id] = (a.affinity[b.id] ?? 0) + 4;
        b.affinity[a.id] = (b.affinity[a.id] ?? 0) + 4;
      }
    }

    if (cleared) {
      const baseGold = Math.round((85 + d.avgLevel * 12) * pMod.goldMult * tMod.goldMult);
      const baseXp = Math.round((140 + d.avgLevel * 22) * pMod.xpMult);

      for (const m of members) {
        const exitPos = world.chunks.findNearestWalkableTile(
          CHAOS_GATE_CENTER.x + world.rng.range(-1.8, 1.8),
          CHAOS_GATE_CENTER.y + world.rng.range(1.4, 2.6),
          4,
        );
        m.x = exitPos.x;
        m.y = exitPos.y;
        m.targetX = exitPos.x;
        m.targetY = exitPos.y;
        m.dungeonId = null;
        m.activity = 'wandering';
        m.objectiveText = `Cleared [${d.name}]!`;
        m.gold += baseGold;
        m.xp += baseXp;

        // Locale-biased loot roll
        const lootId = this.rollLocaleLoot(world, d.locale, pMod.rareBonus);
        addItemToInventory(m, lootId, 1, d.locale === 'Citadel' ? world.rng.int(1, 3) : 0);
        world.market.recordSupplyDelta(lootId, 1, false);

        world.spawnLightBeam(exitPos.x, exitPos.y, 'login');
        world.triggerEmote(m, 'gg');
        world.pushMemory(m, `Cleared [${d.name}] (+${baseXp} XP, +${baseGold}g)`);
        this.combat.checkLevelUp(world, m);
      }

      world.recordEvent(
        `Party cleared [${d.name}]!`,
        CHAOS_GATE_CENTER.x,
        CHAOS_GATE_CENTER.y,
        'dungeon',
      );
    } else {
      // Wipe: warp back at 10% HP with /swt and immediately walk to South Gate Lawn
      for (const m of members) {
        const exitPos = world.chunks.findNearestWalkableTile(
          CHAOS_GATE_CENTER.x + world.rng.range(-1.6, 1.6),
          CHAOS_GATE_CENTER.y + 2.2,
          4,
        );
        const lawnSpot = world.chunks.findNearestWalkableTile(
          world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minX + 2, SOUTH_GATE_LAWN_BOUNDS.maxX - 2),
          world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minY + 1, SOUTH_GATE_LAWN_BOUNDS.maxY - 1),
          4,
        );
        m.x = exitPos.x;
        m.y = exitPos.y;
        m.hp = Math.max(1, Math.round(m.maxHp * 0.1));
        m.dungeonId = null;
        m.activity = 'returning';
        m.targetX = lawnSpot.x;
        m.targetY = lawnSpot.y;
        m.objectiveText = `Wiped in [${d.name}] — limping to South Gate Lawn`;

        world.spawnLightBeam(exitPos.x, exitPos.y, 'logout');
        world.triggerEmote(m, 'swt');
        world.pushMemory(m, `Party wiped inside [${d.name}] (returned at 10% HP)`);
      }

      world.recordEvent(
        `Party wiped inside [${d.name}].`,
        CHAOS_GATE_CENTER.x,
        CHAOS_GATE_CENTER.y,
        'dungeon',
      );
    }

    // Corrupted prefix carries a subtle frontier anomaly ripple flag (handled silently)
    if (pMod.anomalyRisk) {
      world.pendingAnomalyRipple = true;
    }
  }

  private rollLocaleLoot(
    world: WorldState,
    locale: DungeonLocale,
    rareBonus: number,
  ): ItemId {
    const rareRoll = world.rng.next();
    switch (locale) {
      case 'Citadel':
        return world.rng.chance(0.5) ? 'steel_katana' : 'runic_robe';
      case 'Sanctuary':
        if (rareRoll < 0.12 + rareBonus) return world.rng.chance(0.5) ? 'slime_card' : 'wolf_card';
        return world.rng.chance(0.55) ? 'blue_pot' : 'red_pot';
      case 'Labyrinth':
        if (rareRoll < 0.1 + rareBonus) return 'wolf_card';
        return world.rng.chance(0.5) ? 'steel_katana' : 'bone';
      case 'Spire':
        if (rareRoll < 0.35 + rareBonus) return 'steel_katana';
        return world.rng.chance(0.5) ? 'iron_blade' : 'iron_ore';
      case 'Crypt':
      default:
        if (rareRoll < 0.3 + rareBonus) return 'runic_robe';
        return world.rng.chance(0.5) ? 'wolf_cloak' : 'bone';
    }
  }
}
