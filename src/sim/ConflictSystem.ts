import type { Agent } from '../types/agent';
import type { GuildBanner } from '../types/expansion';
import { CHUNK_SIZE } from '../types/world';
import { ROOT_SPAWN_POINTS, SOUTH_GATE_LAWN_BOUNDS } from '../world/RootTownGen';
import type { WorldState } from './WorldState';

const BANNER_COST_GOLD = 800;
const SKIRMISH_DURATION_SEC = 30;
const BOUNTY_PER_OFFENSE = 250;

const BANNER_COLORS = [
  '#9869ff',
  '#38d9f5',
  '#f5c242',
  '#52a858',
  '#e87a35',
  '#e882b8',
];

/**
 * Mild, self-balancing server drama strictly outside Root Town (0,0):
 * 1. Guild Territory Banners (5+ members & 800g) at Frontier Outposts / Water Temple (+10% local loot bonus)
 * 2. Non-Lethal 30-second Guild Skirmishes when rival parties enter claimed territory
 * 3. Hidden 1.5% Rogue trait -> wilderness ambushes -> crimson (#FF3B30) Outlaw flag & gold Bounties
 * 4. Knight & Party Bounty Hunting clearing Outlaw flags for gold rewards
 */
export class ConflictSystem {
  private bannerCheckTimer = 18.0;
  private skirmishCheckTimer = 8.0;
  private rogueAmbushTimer = 10.0;
  private nextBannerId = 1;
  private nextBountyId = 1;

  /** Returns true if agent is within 14 tiles of their own guild's Territory Banner (+10% loot bonus) */
  static hasGuildTerritoryBonus(world: WorldState, agent: Agent): boolean {
    if (!agent.guildTag) return false;
    for (const banner of world.guildBanners) {
      if (
        banner.guildName === agent.guildTag &&
        Math.hypot(agent.x - banner.tileX, agent.y - banner.tileY) <= 14
      ) {
        return true;
      }
    }
    return false;
  }

  update(world: WorldState, dt: number): void {
    // 1. Update active 30-second Guild Skirmishes
    this.updateSkirmishes(world);

    // 2. Sync bounty coordinates & dispatch nearby Knights to hunt active Outlaws
    this.updateBountiesAndHunters(world);

    // 3. Periodic Guild Territory Banner planting (5+ members & 800g)
    this.bannerCheckTimer -= dt;
    if (this.bannerCheckTimer <= 0) {
      this.bannerCheckTimer = world.rng.range(24, 38);
      this.tryPlantGuildBanner(world);
    }

    // 4. Periodic rival party skirmish detection
    this.skirmishCheckTimer -= dt;
    if (this.skirmishCheckTimer <= 0) {
      this.skirmishCheckTimer = world.rng.range(9, 15);
      this.checkRivalSkirmishes(world);
    }

    // 5. Periodic wilderness Rogue ambush check (strictly outside Root Town 0,0)
    this.rogueAmbushTimer -= dt;
    if (this.rogueAmbushTimer <= 0) {
      this.rogueAmbushTimer = world.rng.range(12, 20);
      this.tryRogueAmbush(world);
    }
  }

  private tryPlantGuildBanner(world: WorldState): void {
    // Candidate territories: Frontier Outposts & Sunken Water Temple (never Root Town 0,0)
    const sites: Array<{ name: string; x: number; y: number }> = [];
    for (const op of world.outposts) {
      sites.push({ name: op.name, x: op.centerX + 2, y: op.centerY + 2 });
    }
    for (const lm of world.chunks.landmarks) {
      if (lm.kind === 'water_temple') {
        sites.push({ name: lm.name, x: lm.centerX + 4, y: lm.centerY });
      }
    }

    const unclaimed = sites.filter(
      (s) =>
        !world.guildBanners.some((b) => Math.hypot(b.tileX - s.x, b.tileY - s.y) < 10),
    );
    if (unclaimed.length === 0) return;

    // Find a guild with 5+ members and >= 800g pooled gold
    const guildMembers = new Map<string, Agent[]>();
    for (const a of world.agents) {
      if (!a.online || !a.guildTag) continue;
      let list = guildMembers.get(a.guildTag);
      if (!list) {
        list = [];
        guildMembers.set(a.guildTag, list);
      }
      list.push(a);
    }

    for (const [guildName, members] of guildMembers) {
      if (members.length < 5) continue;
      const totalGold = members.reduce((sum, m) => sum + m.gold, 0);
      if (totalGold < BANNER_COST_GOLD + 200) continue;

      // Deduct 800g evenly across guildmates (permanent gold sink)
      let remaining = BANNER_COST_GOLD;
      const perMember = Math.ceil(BANNER_COST_GOLD / members.length);
      for (const m of members) {
        if (remaining <= 0) break;
        const pay = Math.min(m.gold, perMember, remaining);
        m.gold -= pay;
        remaining -= pay;
      }
      world.totalGoldSunk += BANNER_COST_GOLD;

      const site = world.rng.pick(unclaimed);
      const safe = world.chunks.findNearestWalkableTile(site.x, site.y, 4, false);
      const banner: GuildBanner = {
        id: `banner-${this.nextBannerId++}`,
        guildName,
        locationName: site.name,
        tileX: Math.floor(safe.x),
        tileY: Math.floor(safe.y),
        plantedAt: world.simTime,
        color: BANNER_COLORS[world.guildBanners.length % BANNER_COLORS.length],
        skirmish: null,
      };
      world.guildBanners.push(banner);

      world.recordEvent(
        `TERRITORY: <${guildName}> planted a Guild Banner at [${site.name}] (+10% loot)!`,
        banner.tileX + 0.5,
        banner.tileY + 0.5,
        'skirmish',
      );
      return;
    }
  }

  private checkRivalSkirmishes(world: WorldState): void {
    for (const banner of world.guildBanners) {
      if (banner.skirmish) continue;

      // Check for 2+ rival guild members within 14 tiles of the banner
      const nearby = world.agentHash.queryRadius(
        banner.tileX + 0.5,
        banner.tileY + 0.5,
        14,
        (a) => a.online && Boolean(a.guildTag) && a.guildTag !== banner.guildName,
      );
      if (nearby.length < 2) continue;

      const counts = new Map<string, Agent[]>();
      for (const a of nearby) {
        if (!a.guildTag) continue;
        const list = counts.get(a.guildTag) ?? [];
        list.push(a);
        counts.set(a.guildTag, list);
      }

      for (const [challengerGuild, attackers] of counts) {
        if (attackers.length < 2) continue;

        banner.skirmish = {
          challengerGuild,
          startedAt: world.simTime,
          duration: SKIRMISH_DURATION_SEC,
        };

        for (const a of attackers) {
          a.activity = 'skirmish';
          a.targetX = banner.tileX + 0.5 + world.rng.range(-1.5, 1.5);
          a.targetY = banner.tileY + 0.5 + world.rng.range(-1.5, 1.5);
          a.objectiveText = `Guild Skirmish for [${banner.locationName}]`;
          world.triggerEmote(a, 'swords');
        }

        // Rally nearby defenders of the banner's guild
        const defenders = world.agentHash.queryRadius(
          banner.tileX + 0.5,
          banner.tileY + 0.5,
          18,
          (a) => a.online && a.guildTag === banner.guildName,
        );
        for (const d of defenders) {
          d.activity = 'skirmish';
          d.targetX = banner.tileX + 0.5 + world.rng.range(-1.5, 1.5);
          d.targetY = banner.tileY + 0.5 + world.rng.range(-1.5, 1.5);
          d.objectiveText = `Defending [${banner.locationName}] Banner`;
          world.triggerEmote(d, 'swords');
        }

        world.recordEvent(
          `GUILD SKIRMISH: <${challengerGuild}> challenged <${banner.guildName}> at [${banner.locationName}]!`,
          banner.tileX + 0.5,
          banner.tileY + 0.5,
          'skirmish',
        );
        break;
      }
    }
  }

  private updateSkirmishes(world: WorldState): void {
    for (const banner of world.guildBanners) {
      const sk = banner.skirmish;
      if (!sk) continue;

      // Periodic sword clash emote & spark during the 30s skirmish
      if (world.rng.chance(0.06)) {
        const fighters = world.agentHash.queryRadius(
          banner.tileX + 0.5,
          banner.tileY + 0.5,
          8,
          (a) => a.activity === 'skirmish',
        );
        for (const f of fighters) {
          if (!f.emote) world.triggerEmote(f, 'swords');
        }
      }

      if (world.simTime - sk.startedAt < sk.duration) continue;

      // Resolve non-lethal Guild Skirmish
      const defenders = world.agents.filter(
        (a) => a.online && a.guildTag === banner.guildName && Math.hypot(a.x - banner.tileX, a.y - banner.tileY) <= 18,
      );
      const challengers = world.agents.filter(
        (a) => a.online && a.guildTag === sk.challengerGuild && Math.hypot(a.x - banner.tileX, a.y - banner.tileY) <= 18,
      );

      const defPower = defenders.reduce((s, a) => s + a.level, 25) * world.rng.range(0.85, 1.2);
      const atkPower = challengers.reduce((s, a) => s + a.level, 10) * world.rng.range(0.85, 1.2);

      const challengerWon = atkPower > defPower;
      const winnerGuild = challengerWon ? sk.challengerGuild : banner.guildName;
      const loserGroup = challengerWon ? defenders : challengers;
      const winnerGroup = challengerWon ? challengers : defenders;

      if (challengerWon) {
        banner.guildName = sk.challengerGuild;
        banner.color = BANNER_COLORS[Math.floor(world.simTime) % BANNER_COLORS.length];
      }

      for (const w of winnerGroup) {
        w.activity = 'wandering';
        w.objectiveText = `Won Guild Skirmish at [${banner.locationName}]!`;
        world.triggerEmote(w, 'gg');
        world.pushMemory(w, `Won Guild Skirmish for <${winnerGuild}> at ${banner.locationName}`);
      }

      // Losers warp safely back to South Gate Lawn with /swt
      for (const l of loserGroup) {
        const lawn = world.chunks.findNearestWalkableTile(
          world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minX + 2, SOUTH_GATE_LAWN_BOUNDS.maxX - 2),
          world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minY + 1, SOUTH_GATE_LAWN_BOUNDS.maxY - 1),
          4,
        );
        l.x = lawn.x;
        l.y = lawn.y;
        l.targetX = lawn.x;
        l.targetY = lawn.y;
        l.activity = 'sitting';
        l.stateTimer = 10;
        l.objectiveText = 'Warped to South Gate Lawn after Skirmish';
        world.triggerEmote(l, 'swt');
        world.spawnLightBeam(lawn.x, lawn.y, 'login');
      }

      world.recordEvent(
        `SKIRMISH WON: <${winnerGuild}> holds [${banner.locationName}] Banner!`,
        banner.tileX + 0.5,
        banner.tileY + 0.5,
        'skirmish',
      );
      banner.skirmish = null;
    }
  }

  /**
   * Hidden 1.5% Rogue ambush in outer wilderness chunks (|cx| + |cy| >= 1).
   */
  private tryRogueAmbush(world: WorldState): void {
    const rogues = world.agents.filter((a) => {
      if (!a.online || !a.isRogue || a.activity === 'offline' || a.activity === 'in_dungeon') {
        return false;
      }
      const cx = Math.floor(a.x / CHUNK_SIZE);
      const cy = Math.floor(a.y / CHUNK_SIZE);
      return Math.abs(cx) + Math.abs(cy) >= 1; // Strictly outside Root Town (0,0)
    });

    for (const rogue of rogues) {
      if (!world.rng.chance(0.42)) continue;

      const victim = world.agentHash.findNearest(
        rogue.x,
        rogue.y,
        5.5,
        (a) =>
          a.id !== rogue.id &&
          a.online &&
          !a.isRogue &&
          (!a.guildTag || a.guildTag !== rogue.guildTag) &&
          a.gold >= 30,
      );
      if (!victim) continue;

      const stolen = Math.min(victim.gold, world.rng.int(20, 55));
      victim.gold -= stolen;
      rogue.gold += stolen;
      rogue.offenses = (rogue.offenses ?? 0) + 1;
      rogue.outlawFlag = true;

      const rewardGold = BOUNTY_PER_OFFENSE * rogue.offenses;
      const existingBounty = world.bounties.find((b) => b.rogueId === rogue.id);
      if (existingBounty) {
        existingBounty.offenses = rogue.offenses;
        existingBounty.rewardGold = rewardGold;
        existingBounty.lastSeenX = rogue.x;
        existingBounty.lastSeenY = rogue.y;
      } else {
        world.bounties.unshift({
          id: `bounty-${this.nextBountyId++}`,
          rogueId: rogue.id,
          rogueHandle: rogue.handle,
          offenses: rogue.offenses,
          rewardGold,
          lastSeenX: rogue.x,
          lastSeenY: rogue.y,
          postedAt: world.simTime,
        });
      }

      world.triggerEmote(victim, 'bang');
      world.triggerEmote(rogue, 'swords');
      world.spawnFloatingNumber(rogue.x, rogue.y - 0.85, `OUTLAW ${rewardGold}g!`, '#ff3b30', true);
      world.pushMemory(victim, `Ambushed by Outlaw ${rogue.handle} (-${stolen}g)!`);
      world.pushMemory(rogue, `Ambushed ${victim.handle} (+${stolen}g) — Bounty: ${rewardGold}g`);
      world.recordEvent(
        `BOUNTY POSTED: Outlaw ${rogue.handle} wanted for ${rewardGold}g!`,
        rogue.x,
        rogue.y,
        'bounty',
      );
      return;
    }
  }

  private updateBountiesAndHunters(world: WorldState): void {
    for (let i = world.bounties.length - 1; i >= 0; i--) {
      const bounty = world.bounties[i];
      const rogue = world.getAgentById(bounty.rogueId);
      if (!rogue || !rogue.outlawFlag) {
        world.bounties.splice(i, 1);
        continue;
      }
      bounty.lastSeenX = rogue.x;
      bounty.lastSeenY = rogue.y;

      // Nearby Knights & Parties prioritize hunting crimson-flagged Outlaws
      const knights = world.agentHash.queryRadius(
        rogue.x,
        rogue.y,
        24,
        (a) =>
          a.id !== rogue.id &&
          a.online &&
          !a.outlawFlag &&
          (a.agentClass === 'Knight' || a.level >= rogue.level + 2) &&
          (a.activity === 'hunting' || a.activity === 'wandering' || a.activity === 'idle'),
      );
      for (const k of knights.slice(0, 3)) {
        k.activity = 'bounty_hunt';
        k.targetOutlawId = rogue.id;
        k.targetX = rogue.x;
        k.targetY = rogue.y;
        k.objectiveText = `Hunting Outlaw ${rogue.handle} (${bounty.rewardGold}g)`;
        world.triggerEmote(k, 'swords');
      }
    }
  }

  /** Called by AIScheduler when a Bounty Hunter catches a crimson Outlaw */
  resolveBountyDuel(world: WorldState, hunter: Agent, rogue: Agent): void {
    if (!rogue.outlawFlag || hunter.attackCooldown > 0) return;

    const dx = rogue.x - hunter.x;
    const dy = rogue.y - hunter.y;
    const dist = Math.max(0.01, Math.hypot(dx, dy));
    hunter.attackCooldown = 0.85;
    hunter.bumpOffsetX = (dx / dist) * 0.35;
    hunter.bumpOffsetY = (dy / dist) * 0.35;

    const dmg = Math.max(8, Math.round(hunter.atk * 1.1));
    rogue.hp = Math.max(0, rogue.hp - dmg);
    rogue.hitFlash = 1.0;
    world.spawnFloatingNumber(rogue.x, rogue.y - 0.65, `-${dmg}`, '#ff3b30');

    if (rogue.hp <= Math.max(10, rogue.maxHp * 0.25)) {
      // Outlaw apprehended! Clear crimson flag, award bounty, broadcast to Server Ticker
      const idx = world.bounties.findIndex((b) => b.rogueId === rogue.id);
      const reward = idx !== -1 ? world.bounties[idx].rewardGold : 250;
      if (idx !== -1) world.bounties.splice(idx, 1);

      rogue.outlawFlag = false;
      rogue.offenses = 0;
      rogue.hp = Math.round(rogue.maxHp * 0.5);
      const pad = world.rng.pick(ROOT_SPAWN_POINTS);
      const safe = world.chunks.findNearestWalkableTile(pad.x, pad.y, 4);
      rogue.x = safe.x;
      rogue.y = safe.y;
      rogue.targetX = safe.x;
      rogue.targetY = safe.y;
      rogue.activity = 'returning';
      rogue.objectiveText = 'Apprehended — bounty cleared';
      world.triggerEmote(rogue, 'swt');
      world.spawnLightBeam(safe.x, safe.y, 'login');

      hunter.gold += reward;
      hunter.activity = 'wandering';
      hunter.targetOutlawId = null;
      hunter.objectiveText = `Claimed ${reward}g Bounty!`;
      world.triggerEmote(hunter, 'gg');
      world.spawnFloatingNumber(hunter.x, hunter.y - 0.85, `+${reward}g BOUNTY!`, '#f5c242', true);

      // Release any other hunters targeting this outlaw
      for (const a of world.agents) {
        if (a.targetOutlawId === rogue.id) {
          a.targetOutlawId = null;
          if (a.activity === 'bounty_hunt') a.activity = 'wandering';
        }
      }

      world.pushMemory(hunter, `Apprehended Outlaw ${rogue.handle} (+${reward}g bounty)`);
      world.pushMemory(rogue, `Apprehended by ${hunter.handle}; Outlaw flag cleared`);
      world.recordEvent(
        `Bounty Claimed: ${hunter.handle} apprehended Outlaw ${rogue.handle} for ${reward}g!`,
        hunter.x,
        hunter.y,
        'bounty',
      );
    }
  }
}
