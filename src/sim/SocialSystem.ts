import type { Agent } from '../types/agent';
import { ROOT_SPAWN_POINTS } from '../world/RootTownGen';
import { tryEmitAgentChat } from './ChatGrammar';
import type { WorldState } from './WorldState';

const GUILD_CHARTER_FEE = 500;
const WEDDING_FEE = 1000;
const WEDDING_DURATION = 15;
const WEDDING_ALTAR = { x: 16, y: 17.5 };

const GUILD_NAME_POOL = [
  'Cobalt Knights',
  'Azure Covenant',
  'Starlight Order',
  'Silver Aegis',
  'Crimson Lotus',
  'Dawnbreakers',
  'Rune Syndicate',
  'Verdant Watch',
  'Echo Syndicate',
  'Aether Circle',
  'Mac Anu Guard',
  'Poring Brigade',
];

/**
 * Phase 2 SocialSystem:
 * - Sitting HP/SP regen + /zzz emote after >10s sitting
 * - SpatialHash affinity building + /lv & /... emotes (2.5s duration)
 * - Viewport-capped Town Chat bubbles (max 4 on screen, 12-25s cooldown)
 * - Guild Charter formation (500g pooled gold sink by 3+ high-affinity agents)
 * - Plaza Wedding ceremonies (1,000g gold sink, 15s gathering event, Server Ticker)
 * - Server Traffic Rhythm (vertical login/logout pixel light beams)
 */
export class SocialSystem {
  private trafficTimer = 6.0;
  private regenTickTimer = 0;
  private guildCheckTimer = 9.0;
  private weddingCheckTimer = 14.0;
  private chatPulseTimer = 1.6;
  private weddingSparkleTimer = 0;

  update(world: WorldState, dt: number): void {
    this.regenTickTimer += dt;
    const doRegenTick = this.regenTickTimer >= 1.25;
    if (doRegenTick) this.regenTickTimer -= 1.25;

    // Update active 15s Plaza Wedding ceremony
    if (world.activeWedding) {
      this.updateActiveWedding(world, dt);
    }

    for (let i = 0; i < world.agents.length; i++) {
      const a = world.agents[i];

      if (a.emoteTimer > 0) {
        a.emoteTimer -= dt;
        if (a.emoteTimer <= 0) {
          a.emote = null;
        }
      }

      if (a.activity === 'logging_in') {
        a.beamProgress = Math.min(1, a.beamProgress + dt / 1.2);
        if (a.beamProgress >= 1) {
          a.activity = 'wandering';
          a.objectiveText = 'Arrived in Root Town';
          if (world.rng.chance(0.35)) world.triggerEmote(a, 'gg');
        }
        continue;
      }

      if (a.activity === 'logging_out') {
        a.beamProgress = Math.max(0, a.beamProgress - dt / 1.2);
        if (a.beamProgress <= 0) {
          a.online = false;
          a.activity = 'offline';
          a.objectiveText = 'Offline (disconnected)';
          a.stateTimer = world.rng.range(10, 26);
          world.lastLoggedOutHandle = a.handle;
          world.vendingStalls.delete(a.id);
        }
        continue;
      }

      if (!a.online || a.activity === 'offline') {
        a.stateTimer -= dt;
        if (a.stateTimer <= 0) {
          const pad = world.rng.pick(ROOT_SPAWN_POINTS);
          const safe = world.chunks.findNearestWalkableTile(pad.x, pad.y, 3);
          a.x = safe.x;
          a.y = safe.y;
          a.targetX = safe.x;
          a.targetY = safe.y;
          a.online = true;
          a.wasOffScreen = false;
          a.activity = 'logging_in';
          a.beamProgress = 0;
          a.objectiveText = 'Logging into AETHERIA: ZERO';
          world.spawnLightBeam(safe.x, safe.y, 'login');
          world.pushMemory(a, 'Logged into Root Town: Mac Anu');
        }
        continue;
      }

      // Track continuous sitting duration for /zzz trigger (>10s)
      if (a.activity === 'sitting') {
        a.sittingDuration += dt;
        if (doRegenTick) {
          if (a.hp < a.maxHp) {
            const heal = Math.max(4, Math.round(a.maxHp * 0.12));
            a.hp = Math.min(a.maxHp, a.hp + heal);
            if (world.isInsideViewport(a.x, a.y, 1)) {
              world.spawnFloatingNumber(a.x, a.y - 0.65, `+${heal}`, '#7cc968');
            }
          }

          // Sitting > 10s -> /zzz regenerating emote
          if (a.sittingDuration > 10 && !a.emote && world.rng.chance(0.28)) {
            world.triggerEmote(a, 'zzz');
          } else if (!a.emote && world.rng.chance(0.14)) {
            // Social affinity gain with nearby agents via SpatialHash
            const neighbors = world.agentHash.queryRadius(
              a.x,
              a.y,
              3.8,
              (other) => other.id !== a.id && other.online,
            );
            if (neighbors.length > 0) {
              const partner = world.rng.pick(neighbors);
              a.affinity[partner.id] = (a.affinity[partner.id] ?? 0) + 2;
              partner.affinity[a.id] = (partner.affinity[a.id] ?? 0) + 2;
              world.triggerEmote(a, 'lv');
              if (!partner.emote && world.rng.chance(0.6)) {
                world.triggerEmote(partner, 'lv');
              }
            } else {
              world.triggerEmote(a, 'dots');
            }
          }
        }
      } else {
        a.sittingDuration = 0;
      }
    }

    // Periodic Town Chat speech bubble scheduler (viewport-only, max 4 cap)
    this.chatPulseTimer -= dt;
    if (this.chatPulseTimer <= 0) {
      this.chatPulseTimer = world.rng.range(1.4, 2.6);
      this.scheduleAmbientChat(world);
    }

    // Periodic Guild Charter check (500g gold sink)
    this.guildCheckTimer -= dt;
    if (this.guildCheckTimer <= 0) {
      this.guildCheckTimer = world.rng.range(11, 18);
      this.tryFormGuild(world);
    }

    // Periodic Plaza Wedding check (1,000g gold sink)
    this.weddingCheckTimer -= dt;
    if (this.weddingCheckTimer <= 0) {
      this.weddingCheckTimer = world.rng.range(16, 26);
      if (!world.activeWedding) {
        this.tryStartPlazaWedding(world);
      }
    }

    // Periodic server traffic rhythm (login/logout beams)
    this.trafficTimer -= dt;
    if (this.trafficTimer <= 0) {
      this.trafficTimer = world.rng.range(6.0, 11.0);
      this.triggerRandomLogout(world);
    }
  }

  private scheduleAmbientChat(world: WorldState): void {
    if (world.speechBubbles.length >= 4) return;
    const eligible = world.agents.filter(
      (a) =>
        a.online &&
        a.activity !== 'offline' &&
        a.activity !== 'logging_in' &&
        a.activity !== 'logging_out' &&
        a.activity !== 'fighting' &&
        world.simTime >= a.nextChatAt &&
        world.isInsideViewport(a.x, a.y, 0.5),
    );
    if (eligible.length === 0) return;

    const speaker = world.rng.pick(eligible);
    if (world.activeWedding && Math.hypot(speaker.x - WEDDING_ALTAR.x, speaker.y - WEDDING_ALTAR.y) < 10) {
      tryEmitAgentChat(world, speaker, { pool: 'wedding' });
    } else {
      tryEmitAgentChat(world, speaker);
    }
  }

  /**
   * 500g Guild Charter Fee pooled by 3+ guildless high-affinity agents.
   */
  private tryFormGuild(world: WorldState): void {
    const guildless = world.agents.filter(
      (a) =>
        a.online &&
        !a.guildTag &&
        a.activity !== 'offline' &&
        a.activity !== 'fighting' &&
        a.x >= 2 &&
        a.x <= 30 &&
        a.y >= 2 &&
        a.y <= 32,
    );
    if (guildless.length < 3) return;

    // Look for a cluster of 3 guildless agents with affinity or town proximity pooling >= 500g
    for (let i = 0; i < guildless.length; i++) {
      const leader = guildless[i];
      const peers = world.agentHash.queryRadius(
        leader.x,
        leader.y,
        7.5,
        (other) => other.id !== leader.id && other.online && !other.guildTag,
      );
      if (peers.length < 2) continue;

      // Boost affinity for town camaraderie & sort by highest affinity
      peers.sort(
        (p1, p2) => (leader.affinity[p2.id] ?? 0) - (leader.affinity[p1.id] ?? 0),
      );
      const trio = [leader, peers[0], peers[1]];
      const pooledGold = trio[0].gold + trio[1].gold + trio[2].gold;
      const affinitySum =
        (leader.affinity[peers[0].id] ?? 0) + (leader.affinity[peers[1].id] ?? 0);

      if (pooledGold < GUILD_CHARTER_FEE) continue;
      if (affinitySum < 4 && !world.rng.chance(0.25)) continue;

      // Pick unused guild name
      const availableName = GUILD_NAME_POOL.find((n) => !world.guilds.has(n));
      const guildName = availableName ?? `Aether Guild #${world.guilds.size + 1}`;

      // Deduct 500g proportionally across the 3 founders (permanent gold sink)
      let remaining = GUILD_CHARTER_FEE;
      for (const member of trio) {
        const share = Math.min(member.gold, Math.ceil(remaining / 2));
        member.gold -= share;
        remaining -= share;
      }
      if (remaining > 0) {
        for (const member of trio) {
          const take = Math.min(member.gold, remaining);
          member.gold -= take;
          remaining -= take;
        }
      }
      world.totalGoldSunk += GUILD_CHARTER_FEE;

      world.guilds.set(guildName, {
        id: `guild-${world.guilds.size + 1}`,
        name: guildName,
        foundedAt: world.simTime,
        founderIds: trio.map((m) => m.id),
        memberCount: trio.length,
      });

      for (const member of trio) {
        member.guildTag = guildName;
        world.triggerEmote(member, 'swords');
        world.pushMemory(member, `Founded guild <${guildName}> (500g charter)`);
      }

      world.spawnLightBeam(leader.x, leader.y, 'levelup');
      world.recordEvent(
        `Guild <${guildName}> founded by ${leader.handle} & allies!`,
        leader.x,
        leader.y,
        'guild',
      );
      tryEmitAgentChat(world, leader, { pool: 'social' });
      return;
    }
  }

  /**
   * 1,000g Plaza Wedding Fee split by a max-affinity unmarried pair.
   * Triggers a 15-second Plaza Wedding event drawing nearby idle guests.
   */
  private tryStartPlazaWedding(world: WorldState): void {
    let bestPair: [Agent, Agent] | null = null;
    let bestAffinity = 14; // Threshold for wedding readiness

    for (let i = 0; i < world.agents.length; i++) {
      const a = world.agents[i];
      if (!a.online || a.spouseId || a.activity === 'offline' || a.activity === 'fighting') continue;

      for (const [otherId, score] of Object.entries(a.affinity)) {
        if (score < bestAffinity) continue;
        const b = world.getAgentById(otherId);
        if (!b || !b.online || b.spouseId || b.activity === 'offline' || b.activity === 'fighting') continue;
        if (a.gold + b.gold < WEDDING_FEE) continue;
        bestAffinity = score;
        bestPair = [a, b];
      }
    }

    if (!bestPair) return;
    const [partnerA, partnerB] = bestPair;

    // Split 1,000g wedding fee permanently out of circulation
    const payA = Math.min(partnerA.gold, 500);
    const payB = Math.min(partnerB.gold, WEDDING_FEE - payA);
    const remainder = WEDDING_FEE - payA - payB;
    partnerA.gold -= payA + Math.min(partnerA.gold - payA, remainder);
    partnerB.gold -= payB;
    world.totalGoldSunk += WEDDING_FEE;

    // Close any open stall before wedding
    world.vendingStalls.delete(partnerA.id);
    world.vendingStalls.delete(partnerB.id);

    partnerA.spouseId = partnerB.id;
    partnerA.spouseHandle = partnerB.handle;
    partnerB.spouseId = partnerA.id;
    partnerB.spouseHandle = partnerA.handle;

    partnerA.activity = 'wedding';
    partnerB.activity = 'wedding';
    partnerA.targetX = WEDDING_ALTAR.x - 0.65;
    partnerA.targetY = WEDDING_ALTAR.y;
    partnerB.targetX = WEDDING_ALTAR.x + 0.65;
    partnerB.targetY = WEDDING_ALTAR.y;
    partnerA.objectiveText = `Plaza Wedding with ${partnerB.handle}!`;
    partnerB.objectiveText = `Plaza Wedding with ${partnerA.handle}!`;

    // Bring them near the plaza smoothly if they were far out
    if (Math.hypot(partnerA.x - WEDDING_ALTAR.x, partnerA.y - WEDDING_ALTAR.y) > 14) {
      partnerA.x = WEDDING_ALTAR.x - 2;
      partnerA.y = WEDDING_ALTAR.y + 2;
    }
    if (Math.hypot(partnerB.x - WEDDING_ALTAR.x, partnerB.y - WEDDING_ALTAR.y) > 14) {
      partnerB.x = WEDDING_ALTAR.x + 2;
      partnerB.y = WEDDING_ALTAR.y + 2;
    }

    world.triggerEmote(partnerA, 'lv');
    world.triggerEmote(partnerB, 'lv');
    world.spawnLightBeam(WEDDING_ALTAR.x, WEDDING_ALTAR.y, 'wedding');
    world.pushMemory(partnerA, `Married ${partnerB.handle} in Mac Anu Plaza!`);
    world.pushMemory(partnerB, `Married ${partnerA.handle} in Mac Anu Plaza!`);

    world.activeWedding = {
      id: `wed-${++world.weddingsCount}`,
      partnerAId: partnerA.id,
      partnerBId: partnerB.id,
      partnerAHandle: partnerA.handle,
      partnerBHandle: partnerB.handle,
      tileX: WEDDING_ALTAR.x,
      tileY: WEDDING_ALTAR.y,
      startedAt: world.simTime,
      duration: WEDDING_DURATION,
    };

    world.recordEvent(
      `Plaza Wedding: ${partnerA.handle} & ${partnerB.handle} wed!`,
      WEDDING_ALTAR.x,
      WEDDING_ALTAR.y,
      'wedding',
    );
    world.notifyWatchlistMilestone(
      partnerA.id,
      partnerA.handle,
      `Married ${partnerB.handle} in Mac Anu Plaza!`,
    );
    world.notifyWatchlistMilestone(
      partnerB.id,
      partnerB.handle,
      `Married ${partnerA.handle} in Mac Anu Plaza!`,
    );

    // Invite nearby idle/wandering/sitting agents to walk over & celebrate with /lv
    const guests = world.agentHash.queryRadius(
      WEDDING_ALTAR.x,
      WEDDING_ALTAR.y,
      14,
      (g) =>
        g.id !== partnerA.id &&
        g.id !== partnerB.id &&
        g.online &&
        (g.activity === 'wandering' || g.activity === 'idle' || g.activity === 'sitting'),
    );

    let cheered = false;
    for (let i = 0; i < Math.min(8, guests.length); i++) {
      const guest = guests[i];
      const angle = (i / Math.min(8, guests.length)) * Math.PI * 2;
      const spot = world.chunks.findNearestWalkableTile(
        WEDDING_ALTAR.x + Math.cos(angle) * 2.4,
        WEDDING_ALTAR.y + Math.sin(angle) * 2.0,
        3,
      );
      guest.activity = 'socializing';
      guest.targetX = spot.x;
      guest.targetY = spot.y;
      guest.objectiveText = `Attending ${partnerA.handle} & ${partnerB.handle}'s Wedding`;
      world.triggerEmote(guest, 'lv');
      if (!cheered) {
        cheered = tryEmitAgentChat(world, guest, { pool: 'wedding' });
      }
    }
  }

  private updateActiveWedding(world: WorldState, dt: number): void {
    const w = world.activeWedding;
    if (!w) return;

    this.weddingSparkleTimer -= dt;
    if (this.weddingSparkleTimer <= 0) {
      this.weddingSparkleTimer = 2.4;
      const a = world.getAgentById(w.partnerAId);
      const b = world.getAgentById(w.partnerBId);
      if (a) world.triggerEmote(a, 'lv');
      if (b) world.triggerEmote(b, 'lv');
      world.spawnFloatingNumber(w.tileX, w.tileY - 1.1, '♥ WEDDING ♥', '#ffb8de', true);

      // Nearby guests emit /lv
      const nearby = world.agentHash.queryRadius(w.tileX, w.tileY, 5.5, (g) => g.online);
      for (const g of nearby) {
        if (!g.emote && world.rng.chance(0.55)) {
          world.triggerEmote(g, 'lv');
        }
      }
    }

    if (world.simTime - w.startedAt >= w.duration) {
      const a = world.getAgentById(w.partnerAId);
      const b = world.getAgentById(w.partnerBId);
      if (a && a.activity === 'wedding') {
        a.activity = 'wandering';
        a.objectiveText = 'Celebrating newlywed life';
        world.triggerEmote(a, 'gg');
      }
      if (b && b.activity === 'wedding') {
        b.activity = 'wandering';
        b.objectiveText = 'Celebrating newlywed life';
        world.triggerEmote(b, 'gg');
      }
      world.activeWedding = null;
    }
  }

  private triggerRandomLogout(world: WorldState): void {
    const onlineCount = world.getOnlineAgentCount();
    if (onlineCount <= Math.floor(world.agents.length * 0.86)) return;

    const candidates = world.agents.filter(
      (a) =>
        a.online &&
        a.id !== world.selectedAgentId &&
        (a.activity === 'wandering' || a.activity === 'idle' || a.activity === 'sitting') &&
        a.x >= 4 &&
        a.x <= 28 &&
        a.y >= 6 &&
        a.y <= 30,
    );
    if (candidates.length === 0) return;

    const chosen = world.rng.pick(candidates);
    chosen.activity = 'logging_out';
    chosen.beamProgress = 1;
    chosen.objectiveText = 'Logging out of server...';
    world.triggerEmote(chosen, 'dots');
    world.spawnLightBeam(chosen.x, chosen.y, 'logout');
    world.pushMemory(chosen, 'Logged out from Root Town');
  }
}
