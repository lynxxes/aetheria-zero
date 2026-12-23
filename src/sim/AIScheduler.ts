import type { Agent, Monster } from '../types/agent';
import { isWaterTile, TileType } from '../types/world';
import { recordDesirePathStep } from '../world/DesirePaths';
import type { PioneerExpansion } from '../world/PioneerExpansion';
import { SOUTH_GATE_LAWN_BOUNDS, VENDING_LANE_TILES } from '../world/RootTownGen';
import { tryEmitAgentChat } from './ChatGrammar';
import type { CombatSystem } from './CombatSystem';
import type { ConflictSystem } from './ConflictSystem';
import {
  countSellableItems,
  EconomySystem,
  TOWN_FORGE_SPOT,
} from './EconomySystem';
import { advancePetCombatTick, type EndgameSystem } from './EndgameSystem';
import type { WorldState } from './WorldState';

/**
 * Staggered Utility AI Scheduler & Viewport-Aware Off-Screen Simulation (Expansion 1.1).
 *
 * - Each agent re-evaluates its Utility AI only once every 1.5–3.0 seconds.
 * - Off-screen agents run lightweight statistical ticks and are ALWAYS validated
 *   onto a walkable tile upon re-entering the active camera viewport.
 * - Integrates Chaos Gate gathering, MVP Boss convergence, Pioneer expansion,
 *   Desire Path traffic upgrades, Vending Lanes, Forge, Crafting, Weddings,
 *   Guild Skirmishes, and Outlaw Bounty Hunts.
 */
export class AIScheduler {
  private readonly combat: CombatSystem;
  private readonly economy: EconomySystem;
  private readonly endgame: EndgameSystem;
  private readonly pioneer: PioneerExpansion;
  private readonly conflict: ConflictSystem;

  constructor(
    combat: CombatSystem,
    economy: EconomySystem,
    endgame: EndgameSystem,
    pioneer: PioneerExpansion,
    conflict: ConflictSystem,
  ) {
    this.combat = combat;
    this.economy = economy;
    this.endgame = endgame;
    this.pioneer = pioneer;
    this.conflict = conflict;
  }

  update(world: WorldState, dt: number): void {
    let aiEvalsThisTick = 0;
    let onScreenCount = 0;
    let offScreenCount = 0;

    for (let i = 0; i < world.agents.length; i++) {
      const a = world.agents[i];

      if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - dt * 4);
      if (a.echoAuraTimer > 0) a.echoAuraTimer = Math.max(0, a.echoAuraTimer - dt);
      a.bumpOffsetX *= Math.pow(0.001, dt);
      a.bumpOffsetY *= Math.pow(0.001, dt);
      if (a.attackCooldown > 0) a.attackCooldown = Math.max(0, a.attackCooldown - dt);

      if (
        !a.online ||
        a.activity === 'offline' ||
        a.activity === 'logging_in' ||
        a.activity === 'logging_out' ||
        a.activity === 'in_dungeon'
      ) {
        continue;
      }

      const isFollowed = a.id === world.selectedAgentId;
      const mustSimulateSpatial =
        isFollowed ||
        a.activity === 'wedding' ||
        a.activity === 'dungeon_gathering' ||
        a.activity === 'boss_hunt' ||
        a.activity === 'pioneering' ||
        a.activity === 'bounty_hunt' ||
        a.activity === 'skirmish';
      const onScreen = mustSimulateSpatial || world.isInsideViewport(a.x, a.y, 6);

      if (!onScreen) {
        offScreenCount++;
        a.wasOffScreen = true;
        this.runOffScreenStatisticalTick(world, a);
        continue;
      }

      onScreenCount++;

      // CRITICAL: Validate walkable tile whenever transitioning from off-screen into viewport
      if (a.wasOffScreen) {
        a.wasOffScreen = false;
        if (!world.chunks.isWalkable(a.x, a.y)) {
          const safe = world.chunks.findNearestWalkableTile(a.x, a.y, 10);
          a.x = safe.x;
          a.y = safe.y;
        }
        if (!world.chunks.isWalkable(a.targetX, a.targetY)) {
          const safeTarget = world.chunks.findNearestWalkableTile(a.targetX, a.targetY, 6);
          a.targetX = safeTarget.x;
          a.targetY = safeTarget.y;
        }
      }

      // Staggered Utility AI evaluation (1.5–3.0s per agent)
      if (world.simTime >= a.nextAiAt) {
        a.nextAiAt = world.simTime + world.rng.range(1.5, 3.0);
        aiEvalsThisTick++;
        this.evaluateUtilityDrives(world, a);
      }

      this.executeOnScreenBehavior(world, a, dt);
    }

    world.lastAiEvaluations = aiEvalsThisTick;
    world.activeOnScreenAgents = onScreenCount;
    world.activeOffScreenAgents = offScreenCount;
  }

  private runOffScreenStatisticalTick(world: WorldState, a: Agent): void {
    if (world.simTime - a.lastStatTickAt < 2.4) return;
    a.lastStatTickAt = world.simTime;

    if (a.activity === 'hunting' || a.activity === 'fighting' || a.archetype === 'Grinder') {
      if (world.rng.chance(0.55)) {
        const xpGain = Math.round(14 + a.level * 3.5);
        const goldGain = Math.round(10 + a.level * 2.5);
        a.xp += xpGain;
        a.gold += goldGain;
        advancePetCombatTick(world, a, 2);
        this.combat.checkLevelUp(world, a);
      }
      a.hp = Math.max(
        Math.round(a.maxHp * 0.35),
        Math.min(a.maxHp, a.hp + world.rng.int(-6, 9)),
      );
      a.x += world.rng.range(-1.4, 1.4);
      a.y += world.rng.range(-1.4, 1.4);
    } else {
      a.hp = Math.min(a.maxHp, a.hp + Math.round(a.maxHp * 0.15));
      if (a.archetype === 'Merchant' && world.rng.chance(0.25)) {
        a.gold += world.rng.int(6, 20);
      }
    }
  }

  private evaluateUtilityDrives(world: WorldState, a: Agent): void {
    // Dedicated coordinated states stay locked until resolved
    if (
      a.activity === 'wedding' ||
      a.activity === 'dungeon_gathering' ||
      a.activity === 'pioneering' ||
      a.activity === 'skirmish'
    ) {
      return;
    }

    if (a.activity === 'bounty_hunt') {
      const targetRogue = world.getAgentById(a.targetOutlawId ?? null);
      if (!targetRogue || !targetRogue.online || !targetRogue.outlawFlag) {
        a.targetOutlawId = null;
        a.activity = 'wandering';
        a.objectiveText = 'Bounty hunt ended';
      } else {
        return;
      }
    }

    // Active MVP Boss convergence check
    if (a.activity === 'boss_hunt') {
      if (!world.activeMvpBoss || !world.activeMvpBoss.alive) {
        a.activity = 'wandering';
        a.objectiveText = 'Returning from boss zone';
      } else {
        return;
      }
    }

    // Active Vendors remain seated at their Vending Lane stall until timer expires or sold out
    if (a.activity === 'vending') {
      if (a.stateTimer <= 0 || countSellableItems(a) < 1) {
        this.economy.closeStall(world, a);
      } else {
        return;
      }
    }

    const hpRatio = a.hp / a.maxHp;

    // 1. Low HP drive -> head to South Gate Lawn and sit to regen
    if (hpRatio < 0.45 && a.activity !== 'sitting') {
      const lawnSpot = this.pickSouthGateLawnSpot(world);
      a.activity = 'returning';
      a.targetMonsterId = null;
      a.targetX = lawnSpot.x;
      a.targetY = lawnSpot.y;
      a.objectiveText = 'Returning to South Gate Lawn to regen';
      return;
    }

    // 2. Currently sitting: stay until HP recovered & timer elapsed
    if (a.activity === 'sitting') {
      if (hpRatio >= 0.96 && a.stateTimer <= 0) {
        a.activity = 'wandering';
        a.objectiveText = 'Standing up from South Gate Lawn';
      } else {
        return;
      }
    }

    // 3. Currently fighting: validate monster target
    if (a.activity === 'fighting') {
      const mon = world.getMonsterById(a.targetMonsterId);
      if (mon && mon.alive) {
        return;
      }
      a.targetMonsterId = null;
      a.activity = 'hunting';
    }

    // 4. Join active MVP Boss hunt if within ±15 levels & healthy
    if (
      world.activeMvpBoss &&
      world.activeMvpBoss.alive &&
      hpRatio > 0.75 &&
      Math.abs(a.level - world.activeMvpBoss.level) <= 15 &&
      (a.archetype === 'Grinder' || a.archetype === 'Tamer') &&
      world.rng.chance(0.42)
    ) {
      a.activity = 'boss_hunt';
      a.targetMonsterId = null;
      a.targetX = world.activeMvpBoss.x;
      a.targetY = world.activeMvpBoss.y;
      a.objectiveText = `Converging on MVP ${world.activeMvpBoss.name}`;
      return;
    }

    // 5. Crafting opportunity for Crafters & Merchants
    if (a.archetype === 'Crafter' || a.archetype === 'Merchant') {
      this.economy.tryCraft(world, a);
    }

    // 6. Merchant Vending Lane drive
    if (a.archetype === 'Merchant' && countSellableItems(a) >= 3) {
      const freeTile = this.economy.findFreeVendingTile(world);
      if (freeTile) {
        a.activity = 'shopping';
        a.targetVendorId = 'CLAIM_STALL';
        a.targetX = freeTile.x + 0.5;
        a.targetY = freeTile.y + 0.5;
        a.objectiveText = 'Claiming Vending Lane sidewalk tile';
        return;
      }
    }

    // 7. Town Forge drive (+0 -> +7)
    if (this.economy.canAffordForge(a) && world.rng.chance(0.32)) {
      a.activity = 'forging';
      a.targetMonsterId = null;
      a.targetX = TOWN_FORGE_SPOT.x + world.rng.range(-0.6, 0.6);
      a.targetY = TOWN_FORGE_SPOT.y + world.rng.range(-0.3, 0.5);
      a.objectiveText = `Heading to Town Forge (+${a.gear.plus} -> +${a.gear.plus + 1})`;
      return;
    }

    // 8. Score competing utility drives
    const huntScore =
      (a.archetype === 'Grinder' ? 0.85 : a.archetype === 'Tamer' ? 0.65 : a.archetype === 'Pioneer' ? 0.6 : 0.22) *
      (hpRatio > 0.7 ? 1.0 : 0.25) *
      world.rng.range(0.8, 1.25);

    const sitScore =
      (a.archetype === 'Socialite' ? 0.78 : 0.34) *
      (hpRatio < 0.85 ? 1.4 : 0.85) *
      world.rng.range(0.75, 1.2);

    const shopScore =
      (world.vendingStalls.size > 0 && a.gold >= 45 ? 0.62 : 0.22) *
      (a.archetype === 'Merchant' || a.archetype === 'Crafter' ? 1.25 : 0.95) *
      world.rng.range(0.75, 1.25);

    const strollScore = 0.42 * world.rng.range(0.7, 1.25);

    if (huntScore >= sitScore && huntScore >= shopScore && huntScore >= strollScore) {
      this.assignHuntingGoal(world, a);
    } else if (sitScore >= shopScore && sitScore >= strollScore) {
      const lawnSpot = this.pickSouthGateLawnSpot(world);
      a.activity = 'returning';
      a.targetMonsterId = null;
      a.targetX = lawnSpot.x;
      a.targetY = lawnSpot.y;
      a.objectiveText = 'Walking to South Gate Lawn';
    } else if (shopScore >= strollScore) {
      const stalls = Array.from(world.vendingStalls.values());
      const spot =
        stalls.length > 0
          ? world.rng.pick(stalls)
          : world.rng.pick(VENDING_LANE_TILES);
      const safe = world.chunks.findNearestWalkableTile(
        ('tileX' in spot ? spot.tileX : spot.x) + 0.5,
        ('tileY' in spot ? spot.tileY : spot.y) + 1.1,
        2,
      );
      a.activity = 'shopping';
      a.targetVendorId = null;
      a.targetMonsterId = null;
      a.targetX = safe.x;
      a.targetY = safe.y;
      a.objectiveText = 'Browsing Mac Anu Vending Lane';
    } else {
      const safe = world.chunks.findNearestWalkableTile(
        world.rng.range(7, 25),
        world.rng.range(9, 21),
        4,
      );
      a.activity = 'wandering';
      a.targetMonsterId = null;
      a.targetX = safe.x;
      a.targetY = safe.y;
      a.objectiveText = 'Hanging out near Chaos Gate Plaza';
    }
  }

  private assignHuntingGoal(world: WorldState, a: Agent): void {
    const nearby = world.monsterHash.findNearest(
      a.x,
      a.y,
      14,
      (m) => m.alive && m.level <= a.level + 5,
    );

    if (nearby) {
      a.activity = 'fighting';
      a.targetMonsterId = nearby.id;
      a.targetX = nearby.x;
      a.targetY = nearby.y;
      a.objectiveText = `Fighting Lv.${nearby.level} ${nearby.name}`;
      if (!a.emote) {
        world.triggerEmote(a, nearby.level >= a.level + 2 ? 'bang' : 'swords');
      }
      return;
    }

    let gx = 16;
    let gy = 40;
    let fieldName = 'Poring Meadow';
    if (a.level >= 42 && world.rng.chance(0.45)) {
      // Open-world Lv.45+ Water Temple maritime raid!
      gx = -48 + world.rng.range(-2.5, 2.5);
      gy = 16 + world.rng.range(-2.5, 2.5);
      fieldName = 'Sunken Water Temple';
    } else if (a.level >= 32 && world.rng.chance(0.5)) {
      gx = 16 + world.rng.range(-6, 6);
      gy = -48 + world.rng.range(-5, 5);
      fieldName = 'Frozen Keep';
    } else if (a.level >= 24 && world.rng.chance(0.45)) {
      gx = 48 + world.rng.range(-5, 5);
      gy = 48 + world.rng.range(-5, 5);
      fieldName = 'Rainforest Ziggurat';
    } else if (a.level <= 5) {
      gx = world.rng.range(8, 24);
      gy = world.rng.range(35, 48);
      fieldName = 'Poring Meadow';
    } else if (a.level <= 11) {
      if (world.rng.chance(0.55)) {
        gx = world.rng.range(35, 50);
        gy = world.rng.range(8, 24);
        fieldName = 'East Verdant Woods';
      } else {
        gx = world.rng.range(-20, -6);
        gy = world.rng.range(8, 24);
        fieldName = 'West Breeze Steppe';
      }
    } else {
      gx = world.rng.range(8, 24);
      gy = world.rng.range(-20, -6);
      fieldName = 'North Sunken Ruins';
    }

    const canSail = a.level >= 20 || a.archetype === 'Pioneer';
    const safe = world.chunks.findNearestWalkableTile(gx, gy, 6, canSail);
    a.activity = 'hunting';
    a.targetMonsterId = null;
    a.targetX = safe.x;
    a.targetY = safe.y;
    a.objectiveText = `Marching to ${fieldName}`;
  }

  private pickSouthGateLawnSpot(world: WorldState): { x: number; y: number } {
    return world.chunks.findNearestWalkableTile(
      world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minX + 1, SOUTH_GATE_LAWN_BOUNDS.maxX - 1),
      world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minY + 0.5, SOUTH_GATE_LAWN_BOUNDS.maxY - 0.5),
      5,
    );
  }

  private executeOnScreenBehavior(world: WorldState, a: Agent, dt: number): void {
    if (a.activity === 'sitting' || a.activity === 'vending') {
      a.stateTimer = Math.max(0, a.stateTimer - dt);
      this.updatePetTether(a, dt);
      return;
    }

    // Outlaw Bounty Hunting pursuit & duel
    if (a.activity === 'bounty_hunt') {
      const rogue = world.getAgentById(a.targetOutlawId ?? null);
      if (!rogue || !rogue.online || !rogue.outlawFlag) {
        a.targetOutlawId = null;
        a.activity = 'wandering';
      } else {
        const dist = Math.hypot(rogue.x - a.x, rogue.y - a.y);
        const strikeRange = a.agentClass === 'Mage' ? 2.5 : 1.35;
        if (dist <= strikeRange) {
          this.conflict.resolveBountyDuel(world, a, rogue);
        } else {
          this.moveAgentToward(world, a, rogue.x, rogue.y, dt);
        }
        this.updatePetTether(a, dt);
        return;
      }
    }

    // MVP Boss Convergence & Combat
    if (a.activity === 'boss_hunt') {
      const boss = world.activeMvpBoss;
      if (!boss || !boss.alive) {
        a.activity = 'wandering';
      } else {
        const dist = Math.hypot(boss.x - a.x, boss.y - a.y);
        const strikeRange = a.agentClass === 'Mage' ? 2.8 : 1.75;
        if (dist <= strikeRange) {
          this.endgame.agentStrikeBoss(world, a, boss);
        } else {
          this.moveAgentToward(world, a, boss.x, boss.y, dt);
        }
        this.updatePetTether(a, dt);
        return;
      }
    }

    if (a.activity === 'fighting') {
      const mon: Monster | null = world.getMonsterById(a.targetMonsterId);
      if (!mon || !mon.alive) {
        a.targetMonsterId = null;
        a.activity = 'hunting';
      } else {
        const dist = Math.hypot(mon.x - a.x, mon.y - a.y);
        const attackRange = a.agentClass === 'Mage' ? 2.4 : 1.15;
        if (dist <= attackRange) {
          this.combat.agentStrikeMonster(world, a, mon);
        } else {
          this.moveAgentToward(world, a, mon.x, mon.y, dt);
        }
        this.updatePetTether(a, dt);
        return;
      }
    }

    const dist = Math.hypot(a.targetX - a.x, a.targetY - a.y);
    if (dist > 0.28) {
      this.moveAgentToward(world, a, a.targetX, a.targetY, dt);
    } else if (a.activity === 'pioneering') {
      this.pioneer.completePioneerWork(world, a);
    } else if (a.activity === 'returning') {
      a.activity = 'sitting';
      a.sittingDuration = 0;
      a.stateTimer = world.rng.range(11.0, 20.0);
      a.objectiveText = 'Sitting on South Gate Lawn';
      if (world.rng.chance(0.45)) world.triggerEmote(a, 'dots');
    } else if (a.activity === 'forging') {
      this.economy.attemptForgeUpgrade(world, a);
      a.activity = 'wandering';
      a.objectiveText = 'Finished visiting Town Forge';
    } else if (a.activity === 'shopping') {
      if (a.targetVendorId === 'CLAIM_STALL') {
        a.targetVendorId = null;
        const opened = this.economy.openStall(
          world,
          a,
          Math.floor(a.targetX),
          Math.floor(a.targetY),
        );
        if (!opened) {
          a.activity = 'wandering';
        }
      } else {
        const result = this.economy.tryShopNearbyStalls(world, a);
        if (result.bought && result.itemName && result.price !== undefined) {
          tryEmitAgentChat(world, a, {
            pool: 'bought',
            item: result.itemName,
            price: result.price,
          });
        }
        a.activity = 'wandering';
        a.objectiveText = result.bought
          ? `Upgraded gear at Vending Lane`
          : 'Browsed Vending Lane stalls';
      }
    } else if (a.activity === 'hunting') {
      const mon = world.monsterHash.findNearest(
        a.x,
        a.y,
        10,
        (m) => m.alive && m.level <= a.level + 6,
      );
      if (mon) {
        a.activity = 'fighting';
        a.targetMonsterId = mon.id;
        a.objectiveText = `Fighting Lv.${mon.level} ${mon.name}`;
        world.triggerEmote(a, 'swords');
      }
    }

    this.updatePetTether(a, dt);
  }

  private moveAgentToward(
    world: WorldState,
    a: Agent,
    tx: number,
    ty: number,
    dt: number,
  ): void {
    const inTown = a.x > 2.5 && a.x < 28.5 && a.y > 2.5 && a.y < 22.5;
    const targetInTown = tx > 2.5 && tx < 28.5 && ty > 2.5 && ty < 22.5;
    let steerX = tx;
    let steerY = ty;

    if (inTown !== targetInTown) {
      const outsideX = inTown ? tx : a.x;
      const outsideY = inTown ? ty : a.y;
      if (outsideY >= 23 && (a.x < 13.4 || a.x > 18.6)) {
        steerX = 15.8;
        steerY = inTown ? 22.2 : 24.0;
      } else if (outsideY <= 2 && (a.x < 14.2 || a.x > 17.8)) {
        steerX = 15.8;
        steerY = inTown ? 2.8 : 1.5;
      } else if (outsideX >= 29 && (a.y < 13.2 || a.y > 16.8)) {
        steerX = inTown ? 28.2 : 30.0;
        steerY = 15.0;
      } else if (outsideX <= 2 && (a.y < 13.2 || a.y > 16.8)) {
        steerX = inTown ? 2.8 : 1.5;
        steerY = 15.0;
      }
    }

    const dx = steerX - a.x;
    const dy = steerY - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return;

    const step = Math.min(dist, a.speed * dt);
    const vx = (dx / dist) * step;
    const vy = (dy / dist) * step;

    const prevTileX = Math.floor(a.x);
    const prevTileY = Math.floor(a.y);
    const prevTile = world.chunks.getTileAt(prevTileX, prevTileY);
    const canSail = a.level >= 20 || a.archetype === 'Pioneer';

    let moved = false;
    if (world.chunks.isWalkable(a.x + vx, a.y + vy, canSail)) {
      a.x += vx;
      a.y += vy;
      moved = true;
    } else if (Math.abs(vx) > 0.001 && world.chunks.isWalkable(a.x + vx, a.y, canSail)) {
      a.x += vx;
      moved = true;
    } else if (Math.abs(vy) > 0.001 && world.chunks.isWalkable(a.x, a.y + vy, canSail)) {
      a.y += vy;
      moved = true;
    } else {
      // Gently sidestep without overwriting long-distance mission targets
      const escape = world.chunks.findNearestWalkableTile(
        a.x + (dy >= 0 ? 1 : -1) * 1.2,
        a.y + (dx >= 0 ? -1 : 1) * 1.2,
        3,
        canSail,
      );
      if (
        a.activity === 'pioneering' ||
        a.activity === 'boss_hunt' ||
        a.activity === 'dungeon_gathering' ||
        a.activity === 'wedding'
      ) {
        a.x += (escape.x - a.x) * 0.35;
        a.y += (escape.y - a.y) * 0.35;
        moved = true;
      } else {
        a.targetX = escape.x;
        a.targetY = escape.y;
      }
    }

    if (moved) {
      a.facing = dx >= 0 ? 1 : -1;
      a.walkPhase += dt * 9;

      const curTileX = Math.floor(a.x);
      const curTileY = Math.floor(a.y);
      if (curTileX !== prevTileX || curTileY !== prevTileY) {
        const curTile = world.chunks.getTileAt(curTileX, curTileY);
        const onWater = isWaterTile(curTile);

        // Embarking from land -> water: build shoreline Dock delta & board 16x16 boat
        if (onWater && !isWaterTile(prevTile) && canSail) {
          if (
            prevTile === TileType.Grass ||
            prevTile === TileType.GrassAlt ||
            prevTile === TileType.Sand ||
            prevTile === TileType.DirtPath ||
            prevTile === TileType.Snow ||
            prevTile === TileType.RainforestFloor
          ) {
            world.chunks.setTileDelta(prevTileX, prevTileY, TileType.Dock);
          }
          a.inBoat = true;
        } else {
          a.inBoat = onWater;
        }

        // Phase 3 Desire Paths: grass -> dirt (25 steps) -> cobble (100 steps)
        if (!onWater) {
          const upgrade = recordDesirePathStep(world.chunks, curTileX, curTileY);
          if (upgrade) {
            world.desirePathUpgrades++;
          }
        }
      }
    }
  }

  private updatePetTether(a: Agent, dt: number): void {
    if (!a.pet) return;
    // Tether 1 tile behind the owner
    const desiredX = a.x - a.facing * 0.95;
    const desiredY = a.y + 0.15;
    const dx = desiredX - a.pet.x;
    const dy = desiredY - a.pet.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 4.5) {
      a.pet.x = desiredX;
      a.pet.y = desiredY;
    } else if (dist > 0.05) {
      const follow = Math.min(1, dt * 5.5);
      a.pet.x += dx * follow;
      a.pet.y += dy * follow;
    }
  }
}
