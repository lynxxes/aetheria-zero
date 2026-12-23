import type { Agent } from '../types/agent';
import type { ItemId } from '../types/economy';
import type { RetiredLegend } from '../types/endgame';
import type { NamedRelic } from '../types/expansion';
import { addItemToInventory } from './EconomySystem';
import type { WorldState } from './WorldState';

const RELIC_EPITHETS = [
  'Oathbreaker',
  'Dawnfang',
  'Starfall',
  'Aegis of the South Gate',
  'Twilight Edge',
  'Whisper of Mac Anu',
  'Solstice Cleaver',
  'Sovereign Crest',
  'Aether Weaver',
  'Valkyrie Echo',
  'Chrono Fang',
  'Runebringer',
];

const RELIC_PREFIXES = [
  'Gilded',
  'Astral',
  'Sunken',
  'Frostbound',
  'Radiant',
  'Eternal',
];

function appendRelicHistory(relic: NamedRelic, line: string): void {
  relic.history.unshift(line);
  if (relic.history.length > 5) {
    relic.history.length = 5;
  }
}

/**
 * Named Artifact Lineage System.
 *
 * Promotes +7 Forged gear and MVP Field Boss signature drops into persistent
 * named relics with provenance history, boss kill tallies, trade counts,
 * and 50/50 generational succession upon Level 99 retirement.
 */
export function registerNamedRelic(
  world: WorldState,
  creator: Agent,
  itemId: ItemId | 'custom_weapon',
  itemName: string,
  plus: number,
  originText: string,
): NamedRelic {
  const shortHandle = creator.handle.replace(/[_0-9]+$/, '') || creator.handle;
  const roll = world.rng.next();
  const title =
    roll < 0.48
      ? `${shortHandle}'s ${world.rng.pick(RELIC_EPITHETS)}`
      : roll < 0.78
        ? world.rng.pick(RELIC_EPITHETS)
        : `${world.rng.pick(RELIC_PREFIXES)} ${itemName}`;

  const relic: NamedRelic = {
    id: `relic-${world.relics.length + 1}-${Math.floor(world.simTime)}`,
    title,
    itemId,
    itemName,
    plus,
    creatorHandle: creator.handle,
    currentOwnerId: creator.id,
    currentOwnerHandle: creator.handle,
    mountedLegendId: null,
    consignedVendorId: null,
    bossesSlain: 0,
    totalTrades: 0,
    createdAt: world.simTime,
    history: [originText],
  };

  world.relics.unshift(relic);
  creator.namedRelicId = relic.id;

  world.spawnLightBeam(creator.x, creator.y, 'levelup');
  world.pushMemory(creator, `Birthed Named Relic [${relic.title}]!`);
  world.recordEvent(
    `NAMED RELIC: ${creator.handle} created [${relic.title}]!`,
    creator.x,
    creator.y,
    'relic',
  );
  world.notifyWatchlistMilestone(
    creator.id,
    creator.handle,
    `Created Named Relic [${relic.title}]!`,
  );

  return relic;
}

export function recordRelicBossSlay(
  world: WorldState,
  agent: Agent,
  bossName: string,
): void {
  const relic = world.getRelicById(agent.namedRelicId);
  if (!relic) return;
  relic.bossesSlain++;
  appendRelicHistory(relic, `Slew MVP ${bossName} with ${agent.handle}`);
}

/**
 * Generational Succession when a Level 99 owner retires:
 * - 50% chance: permanently mounted on their Root Town Memorial Statue (inspectable on click).
 * - 50% chance: consigned to a Root Town Vending Lane merchant for a new generation to buy.
 */
export function handleRelicSuccessionOnRetirement(
  world: WorldState,
  veteran: Agent,
  legend: RetiredLegend,
): void {
  const relic = world.getRelicById(veteran.namedRelicId);
  if (!relic) return;

  relic.currentOwnerId = null;
  relic.currentOwnerHandle = null;

  if (world.rng.chance(0.5)) {
    // 50%: Mount permanently on Memorial Statue
    legend.mountedRelicId = relic.id;
    relic.mountedLegendId = legend.id;
    appendRelicHistory(
      relic,
      `Mounted on ${legend.handle}'s Memorial Statue in Root Town`,
    );
    world.recordEvent(
      `RELIC ENSHRINED: [${relic.title}] mounted on ${legend.handle}'s Memorial!`,
      legend.tileX + 0.5,
      legend.tileY + 0.5,
      'relic',
    );
  } else {
    // 50%: Consign to a Root Town Vending Lane Merchant
    const merchants = world.agents.filter(
      (a) => a.online && a.id !== veteran.id && a.archetype === 'Merchant',
    );
    if (merchants.length > 0) {
      const merchant = world.rng.pick(merchants);
      relic.consignedVendorId = merchant.id;
      const consignmentItem: ItemId =
        relic.itemId === 'custom_weapon' ? 'steel_katana' : relic.itemId;
      addItemToInventory(merchant, consignmentItem, 1, Math.max(5, relic.plus));
      appendRelicHistory(
        relic,
        `Consigned to ${merchant.handle}'s Vending Lane stall`,
      );
      world.pushMemory(merchant, `Received consigned Relic [${relic.title}] for sale`);
      world.recordEvent(
        `RELIC CONSIGNED: [${relic.title}] listed on Vending Lane by ${merchant.handle}!`,
        merchant.x,
        merchant.y,
        'relic',
      );
    } else {
      legend.mountedRelicId = relic.id;
      relic.mountedLegendId = legend.id;
      appendRelicHistory(relic, `Enshrined with ${legend.handle}`);
    }
  }
}

/**
 * Transfers consigned NamedRelic ownership when a buyer purchases it from a Vending Stall.
 */
export function transferConsignedRelicOnTrade(
  world: WorldState,
  vendor: Agent,
  buyer: Agent,
  itemId: ItemId,
): NamedRelic | null {
  const relic = world.relics.find(
    (r) =>
      r.consignedVendorId === vendor.id &&
      (r.itemId === itemId || (r.itemId === 'custom_weapon' && itemId === 'steel_katana')),
  );
  if (!relic) return null;

  relic.consignedVendorId = null;
  relic.currentOwnerId = buyer.id;
  relic.currentOwnerHandle = buyer.handle;
  relic.totalTrades++;
  buyer.namedRelicId = relic.id;
  appendRelicHistory(relic, `Purchased by ${buyer.handle} from ${vendor.handle}`);

  world.recordEvent(
    `RELIC INHERITED: ${buyer.handle} acquired [${relic.title}]!`,
    buyer.x,
    buyer.y,
    'relic',
  );
  return relic;
}
