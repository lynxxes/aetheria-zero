import type { Agent, Monster } from '../types/agent';
import { MASTER_ITEMS, type ItemId } from '../types/economy';
import { ROOT_SPAWN_POINTS } from '../world/RootTownGen';
import { deriveStats, promoteAgentIfEligible, xpRequiredForLevel } from './AgentFactory';
import {
  addItemToInventory,
  getItemQty,
  removeItemFromInventory,
} from './EconomySystem';
import { advancePetCombatTick } from './EndgameSystem';
import { ConflictSystem } from './ConflictSystem';
import type { WorldState } from './WorldState';

/**
 * Handles bump-to-attack combat, Master Item Table drops (including 0.5% Rare
 * Slime/Wolf Cards with Gold Loot Beams), Red Potion usage, and monster ecology.
 */
export class CombatSystem {
  updateMonsters(world: WorldState, dt: number): void {
    for (let i = 0; i < world.monsters.length; i++) {
      const m = world.monsters[i];

      if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt * 4);
      m.bumpOffsetX *= Math.pow(0.001, dt);
      m.bumpOffsetY *= Math.pow(0.001, dt);
      if (m.attackCooldown > 0) m.attackCooldown = Math.max(0, m.attackCooldown - dt);

      if (!m.alive) {
        m.respawnTimer -= dt;
        if (m.respawnTimer <= 0) {
          const respawnPos = world.chunks.findNearestWalkableTile(
            m.homeX + world.rng.range(-2.5, 2.5),
            m.homeY + world.rng.range(-2.5, 2.5),
            6,
          );
          m.x = respawnPos.x;
          m.y = respawnPos.y;
          m.targetX = respawnPos.x;
          m.targetY = respawnPos.y;
          m.hp = m.maxHp;
          m.aggroAgentId = null;
          m.alive = true;
        }
        continue;
      }

      const onScreen = world.isInsideViewport(m.x, m.y, 6);
      if (!onScreen && !m.aggroAgentId) continue;

      let targetAgent: Agent | null = null;
      if (m.aggroAgentId) {
        targetAgent = world.getAgentById(m.aggroAgentId);
        if (
          !targetAgent ||
          !targetAgent.online ||
          targetAgent.activity === 'offline' ||
          Math.hypot(targetAgent.x - m.homeX, targetAgent.y - m.homeY) > 14
        ) {
          m.aggroAgentId = null;
          targetAgent = null;
        }
      }

      if (targetAgent) {
        const dx = targetAgent.x - m.x;
        const dy = targetAgent.y - m.y;
        const dist = Math.hypot(dx, dy);
        m.facing = dx >= 0 ? 1 : -1;

        if (dist <= 1.15) {
          if (m.attackCooldown <= 0) {
            this.monsterStrikeAgent(world, m, targetAgent);
          }
        } else {
          this.stepMonsterToward(world, m, targetAgent.x, targetAgent.y, 1.85, dt);
        }
      } else {
        m.aiTimer -= dt;
        if (m.aiTimer <= 0) {
          m.aiTimer = world.rng.range(2.2, 5.2);
          const candidate = world.chunks.findNearestWalkableTile(
            m.homeX + world.rng.range(-4, 4),
            m.homeY + world.rng.range(-4, 4),
            4,
          );
          m.targetX = candidate.x;
          m.targetY = candidate.y;
        }
        const dist = Math.hypot(m.targetX - m.x, m.targetY - m.y);
        if (dist > 0.15) {
          this.stepMonsterToward(world, m, m.targetX, m.targetY, 1.0, dt);
        }
      }
    }
  }

  private stepMonsterToward(
    world: WorldState,
    m: Monster,
    tx: number,
    ty: number,
    speed: number,
    dt: number,
  ): void {
    const dx = tx - m.x;
    const dy = ty - m.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return;
    const step = Math.min(dist, speed * dt);
    const nx = m.x + (dx / dist) * step;
    const ny = m.y + (dy / dist) * step;
    if (world.chunks.isWalkable(nx, ny)) {
      m.x = nx;
      m.y = ny;
      m.facing = dx >= 0 ? 1 : -1;
      m.walkPhase += dt * 7;
    } else {
      m.targetX = m.x;
      m.targetY = m.y;
    }
  }

  agentStrikeMonster(world: WorldState, agent: Agent, monster: Monster): void {
    if (!monster.alive || agent.attackCooldown > 0) return;

    const dx = monster.x - agent.x;
    const dy = monster.y - agent.y;
    const dist = Math.max(0.01, Math.hypot(dx, dy));

    agent.facing = dx >= 0 ? 1 : -1;
    agent.attackCooldown = agent.agentClass === 'Mage' ? 1.15 : 0.85;
    agent.bumpOffsetX = (dx / dist) * 0.38;
    agent.bumpOffsetY = (dy / dist) * 0.38;

    const isCrit = world.rng.chance(agent.agentClass === 'Tamer' ? 0.22 : 0.14);
    const variance = world.rng.range(0.85, 1.15);
    const rawDamage = agent.atk * variance * (isCrit ? 1.65 : 1.0);
    const dmg = Math.max(2, Math.round(rawDamage));

    monster.hp = Math.max(0, monster.hp - dmg);
    monster.hitFlash = 1.0;
    monster.aggroAgentId = agent.id;
    advancePetCombatTick(world, agent, 1);

    world.spawnFloatingNumber(
      monster.x + world.rng.range(-0.2, 0.2),
      monster.y - 0.55,
      isCrit ? `${dmg}!` : `${dmg}`,
      isCrit ? '#fff08a' : '#ffffff',
      isCrit,
    );

    if (monster.hp <= 0) {
      this.handleMonsterDefeated(world, agent, monster);
    }
  }

  private monsterStrikeAgent(world: WorldState, monster: Monster, agent: Agent): void {
    const dx = agent.x - monster.x;
    const dy = agent.y - monster.y;
    const dist = Math.max(0.01, Math.hypot(dx, dy));

    monster.attackCooldown = 1.35;
    monster.bumpOffsetX = (dx / dist) * 0.32;
    monster.bumpOffsetY = (dy / dist) * 0.32;

    const dmg = Math.max(
      1,
      Math.round(monster.atk * world.rng.range(0.85, 1.15) - agent.def * 0.45),
    );
    agent.hp = Math.max(0, agent.hp - dmg);
    agent.hitFlash = 1.0;

    world.spawnFloatingNumber(
      agent.x + world.rng.range(-0.2, 0.2),
      agent.y - 0.55,
      `-${dmg}`,
      '#ff6b7a',
      false,
    );

    // Auto-drink Red Potion when HP drops below 45% (Restores 40% HP)
    if (agent.hp > 0 && agent.hp < agent.maxHp * 0.45 && getItemQty(agent, 'red_pot') > 0) {
      removeItemFromInventory(agent, 'red_pot', 1);
      const heal = Math.round(agent.maxHp * 0.4);
      agent.hp = Math.min(agent.maxHp, agent.hp + heal);
      world.spawnFloatingNumber(agent.x, agent.y - 0.75, `+${heal} HP`, '#7cc968');
      world.pushMemory(agent, `Drank Red Potion (+${heal} HP)`);
    }

    // Fleeing below 20% HP triggers /swt emote
    if (agent.hp > 0 && agent.hp < agent.maxHp * 0.2) {
      agent.activity = 'returning';
      agent.targetMonsterId = null;
      agent.objectiveText = 'Fleeing to South Gate Lawn (<20% HP)';
      world.triggerEmote(agent, 'swt');
      monster.aggroAgentId = null;
      return;
    }

    if (agent.hp <= 0) {
      const pad = world.rng.pick(ROOT_SPAWN_POINTS);
      const safe = world.chunks.findNearestWalkableTile(pad.x, pad.y, 4);
      agent.x = safe.x;
      agent.y = safe.y;
      agent.targetX = safe.x;
      agent.targetY = safe.y;
      agent.hp = Math.max(10, Math.round(agent.maxHp * 0.45));
      agent.targetMonsterId = null;
      agent.activity = 'returning';
      agent.objectiveText = 'Recovering after KO';
      world.triggerEmote(agent, 'swt');
      monster.aggroAgentId = null;
      world.spawnLightBeam(safe.x, safe.y, 'login');
      world.pushMemory(agent, `Defeated by Lv.${monster.level} ${monster.name}, warped to town`);
    }
  }

  private handleMonsterDefeated(
    world: WorldState,
    agent: Agent,
    monster: Monster,
  ): void {
    monster.alive = false;
    monster.aggroAgentId = null;
    monster.respawnTimer = world.rng.range(10, 18);

    agent.targetMonsterId = null;
    const territoryBonus = ConflictSystem.hasGuildTerritoryBonus(world, agent);
    const goldGain = territoryBonus
      ? Math.round(monster.goldReward * 1.1)
      : monster.goldReward;
    agent.gold += goldGain;
    agent.xp += monster.xpReward;

    // Master Item Table drops with exact spec rates (+10% drop rate under Guild Banner)
    this.rollMasterItemDrops(world, agent, monster, territoryBonus ? 1.1 : 1.0);

    this.checkLevelUp(world, agent);

    if (agent.hp < agent.maxHp * 0.42) {
      agent.activity = 'returning';
      agent.objectiveText = 'Heading to South Gate Lawn to regen';
      if (agent.hp < agent.maxHp * 0.2) {
        world.triggerEmote(agent, 'swt');
      }
    } else {
      agent.activity = 'hunting';
      agent.objectiveText = 'Scanning field for next target';
    }
  }

  private rollMasterItemDrops(
    world: WorldState,
    agent: Agent,
    monster: Monster,
    dropMult = 1.0,
  ): void {
    // 1. Rare Relic Card roll (0.5% on Slime / Wolf -> Gold Loot Beam + Server Ticker + /!)
    let rareCard: ItemId | null = null;
    if (monster.kind === 'slime' && world.rng.chance(0.005 * dropMult)) rareCard = 'slime_card';
    else if (monster.kind === 'wolf' && world.rng.chance(0.005 * dropMult)) rareCard = 'wolf_card';

    if (rareCard) {
      const def = MASTER_ITEMS[rareCard];
      addItemToInventory(agent, rareCard, 1);
      world.market.recordSupplyDelta(rareCard, 1, false);
      world.spawnLootBeam(monster.x, monster.y, def.name, 'epic');
      world.triggerEmote(agent, 'bang');
      world.pushMemory(agent, `Dropped RARE [${def.name}] from ${monster.name}!`);
      world.recordEvent(
        `${agent.handle} looted a rare [${def.name}]!`,
        monster.x,
        monster.y,
        'loot',
      );
      return;
    }

    // 1b. Water Temple open-world Lv.45+ aquatic loot drops
    const inWaterTemple = monster.x < -36 && monster.x > -60 && monster.y > 4 && monster.y < 28;
    if (inWaterTemple && world.rng.chance(0.28 * dropMult)) {
      const aquaticId: ItemId = world.rng.chance(0.22) ? 'trident_shard' : 'abyssal_pearl';
      const def = MASTER_ITEMS[aquaticId];
      addItemToInventory(agent, aquaticId, 1);
      world.market.recordSupplyDelta(aquaticId, 1, false);
      world.spawnLootBeam(monster.x, monster.y, def.name, aquaticId === 'trident_shard' ? 'epic' : 'rare');
      world.triggerEmote(agent, 'bang');
      world.pushMemory(agent, `Recovered [${def.name}] from Sunken Water Temple!`);
      return;
    }

    // 2. Primary material drops per Master Item Table
    let droppedId: ItemId | null = null;
    if (monster.kind === 'slime' && world.rng.chance(0.6 * dropMult)) droppedId = 'jelly';
    else if ((monster.kind === 'wolf' || monster.kind === 'ice_wolf') && world.rng.chance(0.5 * dropMult)) droppedId = 'pelt';
    else if (monster.kind === 'goblin' && world.rng.chance(0.55 * dropMult)) droppedId = 'iron_ore';
    else if ((monster.kind === 'skeleton' || monster.kind === 'frost_golem') && world.rng.chance(0.45 * dropMult)) droppedId = 'bone';

    // Rainforest Ziggurat exotic herb bonus drop
    if (!droppedId && monster.x >= 32 && monster.y >= 32 && world.rng.chance(0.35 * dropMult)) {
      droppedId = 'exotic_herb';
    }

    if (droppedId) {
      const def = MASTER_ITEMS[droppedId];
      if (agent.inventoryCount < agent.maxInventory) {
        addItemToInventory(agent, droppedId, 1);
        world.market.recordSupplyDelta(droppedId, 1, false);
      }
      world.spawnLootBeam(monster.x, monster.y, def.name, 'common');
    }
  }

  checkLevelUp(world: WorldState, agent: Agent): void {
    while (agent.xp >= agent.xpToNext && agent.level < 99) {
      agent.xp -= agent.xpToNext;
      agent.level++;
      agent.xpToNext = xpRequiredForLevel(agent.level);
      const stats = deriveStats(
        agent.level,
        agent.agentClass,
        agent.gear,
        agent.pet?.stage === 'adult',
        agent.hasRoyalCrown,
      );
      agent.maxHp = stats.maxHp;
      agent.hp = stats.maxHp;
      agent.atk = stats.atk;
      agent.def = stats.def;

      world.spawnLightBeam(agent.x, agent.y, 'levelup');
      world.spawnFloatingNumber(agent.x, agent.y - 0.9, `LV ${agent.level}!`, '#fff08a', true);
      world.triggerEmote(agent, 'gg');
      world.pushMemory(agent, `Reached Level ${agent.level}!`);

      // Major milestones (Lv 25 / 50 / 99) post to the Server Ticker
      if (agent.level === 25 || agent.level === 50 || agent.level === 99) {
        world.recordEvent(
          `${agent.handle} reached milestone Level ${agent.level}!`,
          agent.x,
          agent.y,
          'level',
        );
      }
      if (agent.level === 50 || agent.level === 99) {
        world.notifyWatchlistMilestone(
          agent.id,
          agent.handle,
          `Reached milestone Level ${agent.level}!`,
        );
      }

      promoteAgentIfEligible(world, agent);
    }
  }
}
