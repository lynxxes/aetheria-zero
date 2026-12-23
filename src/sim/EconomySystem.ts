import type { Agent } from '../types/agent';
import {
  MASTER_ITEMS,
  MASTER_ITEM_IDS,
  type InventoryStack,
  type ItemId,
  type VendingStall,
} from '../types/economy';
import { VENDING_LANE_TILES } from '../world/RootTownGen';
import { deriveStats } from './AgentFactory';
import {
  registerNamedRelic,
  transferConsignedRelicOnTrade,
} from './RelicSystem';
import type { WorldState } from './WorldState';

export const TOWN_FORGE_SPOT = { x: 22.5, y: 8.5 };

const CRAFT_ORDER: readonly ItemId[] = [
  'steel_katana',
  'runic_robe',
  'iron_blade',
  'wolf_cloak',
  'blue_pot',
  'red_pot',
];

const FORGE_SUCCESS_RATES: Record<number, number> = {
  0: 1.0, // -> +1
  1: 1.0, // -> +2
  2: 1.0, // -> +3
  3: 1.0, // -> +4
  4: 0.65, // -> +5
  5: 0.4, // -> +6
  6: 0.2, // -> +7
};

export function recalcInventoryCount(agent: Agent): void {
  let total = 0;
  for (let i = 0; i < agent.inventory.length; i++) {
    total += agent.inventory[i].qty;
  }
  agent.inventoryCount = total;
}

export function addItemToInventory(
  agent: Agent,
  itemId: ItemId,
  qty = 1,
  plus = 0,
): void {
  if (qty <= 0) return;
  const existing = agent.inventory.find(
    (s) => s.itemId === itemId && (s.plus ?? 0) === plus,
  );
  if (existing) {
    existing.qty += qty;
  } else {
    agent.inventory.push({ itemId, qty, plus: plus > 0 ? plus : undefined });
  }
  recalcInventoryCount(agent);
}

export function removeItemFromInventory(
  agent: Agent,
  itemId: ItemId,
  qty = 1,
  plus?: number,
): boolean {
  const idx = agent.inventory.findIndex(
    (s) => s.itemId === itemId && (plus === undefined || (s.plus ?? 0) === plus),
  );
  if (idx === -1 || agent.inventory[idx].qty < qty) return false;
  agent.inventory[idx].qty -= qty;
  if (agent.inventory[idx].qty <= 0) {
    agent.inventory.splice(idx, 1);
  }
  recalcInventoryCount(agent);
  return true;
}

export function getItemQty(agent: Agent, itemId: ItemId): number {
  let sum = 0;
  for (const s of agent.inventory) {
    if (s.itemId === itemId) sum += s.qty;
  }
  return sum;
}

export function countSellableItems(agent: Agent): number {
  let total = 0;
  for (const s of agent.inventory) {
    // Merchants keep 1 emergency red_pot for themselves if they have multiples
    if (s.itemId === 'red_pot') {
      total += Math.max(0, s.qty - 1);
    } else {
      total += s.qty;
    }
  }
  return total;
}

/**
 * Picks the highest-value item stack in an agent's inventory to feature
 * on their Vending Lane signboard.
 */
export function pickFeaturedSellStack(
  world: WorldState,
  agent: Agent,
): InventoryStack | null {
  let best: InventoryStack | null = null;
  let bestValue = -1;
  for (const stack of agent.inventory) {
    if (stack.itemId === 'red_pot' && stack.qty <= 1) continue;
    const price = world.market.getPrice(stack.itemId) + (stack.plus ?? 0) * 55;
    if (price > bestValue) {
      bestValue = price;
      best = stack;
    }
  }
  return best;
}

/**
 * Manages the Regional Market Ledger, Crafting, Town Forge (+0 to +7 gold sink),
 * Merchant Vending Lanes, and SpatialHash-powered autonomous shopping.
 */
export class EconomySystem {
  private marketDriftTimer = 3.5;

  update(world: WorldState, dt: number): void {
    // 1. Validate active vending stalls (close if owner logged off or left tile)
    for (const [ownerId, stall] of world.vendingStalls) {
      const owner = world.getAgentById(ownerId);
      if (!owner || !owner.online || owner.activity !== 'vending') {
        world.vendingStalls.delete(ownerId);
        continue;
      }
      // Refresh signboard price if MarketLedger shifted
      const featured = pickFeaturedSellStack(world, owner);
      if (!featured) {
        this.closeStall(world, owner);
        continue;
      }
      const def = MASTER_ITEMS[featured.itemId];
      const plus = featured.plus ?? 0;
      const livePrice = Math.round(world.market.getPrice(featured.itemId) + plus * 55);
      stall.itemId = featured.itemId;
      stall.itemName = def.name;
      stall.plus = plus;
      stall.price = livePrice;
      stall.signText = formatSignboard(def.name, plus, livePrice);
    }

    // 2. Organic background regional trade & supply/demand breathing
    this.marketDriftTimer -= dt;
    if (this.marketDriftTimer <= 0) {
      this.marketDriftTimer = world.rng.range(4.0, 7.0);
      this.runMarketPulse(world);
    }
  }

  private runMarketPulse(world: WorldState): void {
    // Pick 2 items to reflect regional caravan/NPC demand so ledger visibly drifts
    for (let k = 0; k < 2; k++) {
      const id = world.rng.pick(MASTER_ITEM_IDS);
      const entry = world.market.getEntry(id);
      if (MASTER_ITEMS[id].rare) continue;
      // Gentle mean-reversion plus random market shock
      const bias = entry.currentStock > entry.targetStock ? -1 : 1;
      const shock = world.rng.chance(0.55) ? bias * world.rng.int(1, 3) : world.rng.int(-3, 3);
      if (shock !== 0) {
        world.market.recordSupplyDelta(id, shock, false);
      }
    }
  }

  canAffordForge(agent: Agent): boolean {
    if (agent.gear.plus >= 7) return false;
    const cost = 50 * (agent.gear.plus + 1);
    return agent.gold >= cost + 60;
  }

  /**
   * Executes a Town Forge upgrade (+0 to +7) with permanent gold sink and
   * authentic Ragnarok break-to-+0 risk above +4.
   */
  attemptForgeUpgrade(world: WorldState, agent: Agent): void {
    if (agent.gear.plus >= 7) return;
    const currentPlus = agent.gear.plus;
    const cost = 50 * (currentPlus + 1);
    if (agent.gold < cost) return;

    agent.gold -= cost;
    world.totalGoldSunk += cost;

    const rate = FORGE_SUCCESS_RATES[currentPlus] ?? 0.2;
    const success = world.rng.chance(rate);

    if (success) {
      agent.gear.plus = currentPlus + 1;
      const stats = deriveStats(agent.level, agent.agentClass, agent.gear);
      agent.maxHp = stats.maxHp;
      agent.atk = stats.atk;
      agent.def = stats.def;

      const label = `+${agent.gear.plus} ${agent.gear.weapon}`;
      world.spawnFloatingNumber(agent.x, agent.y - 0.8, `FORGE +${agent.gear.plus}!`, '#f5c242', agent.gear.plus >= 5);
      world.pushMemory(agent, `Forged ${label} (-${cost}g)`);

      if (agent.gear.plus >= 5) {
        world.triggerEmote(agent, 'gg');
      }
      if (agent.gear.plus >= 6) {
        world.spawnLightBeam(agent.x, agent.y, 'levelup');
        world.recordEvent(
          `${agent.handle} forged a ${label}!`,
          agent.x,
          agent.y,
          'forge',
        );
      }
      if (agent.gear.plus === 7) {
        registerNamedRelic(
          world,
          agent,
          'custom_weapon',
          agent.gear.weapon,
          7,
          `Forged to +7 at Mac Anu Town Forge by ${agent.handle}`,
        );
      }
    } else {
      // Failure above +4 resets to +0 and emits /swt
      const prevLabel = `+${currentPlus} ${agent.gear.weapon}`;
      agent.gear.plus = 0;
      const stats = deriveStats(agent.level, agent.agentClass, agent.gear);
      agent.maxHp = stats.maxHp;
      agent.atk = stats.atk;
      agent.def = stats.def;

      world.triggerEmote(agent, 'swt');
      world.spawnFloatingNumber(agent.x, agent.y - 0.8, 'FORGE FAILED -> +0', '#ff6b7a', true);
      world.pushMemory(agent, `Failed +${currentPlus + 1} forge on ${prevLabel}, reset to +0`);
    }
  }

  /**
   * Attempts to craft the highest-value item the agent holds recipe materials for.
   * Crafters may also buy missing raw materials when flush with gold.
   */
  tryCraft(world: WorldState, agent: Agent): ItemId | null {
    for (const itemId of CRAFT_ORDER) {
      const def = MASTER_ITEMS[itemId];
      if (!def.recipe) continue;

      let canCraft = true;
      for (const [matId, needed] of Object.entries(def.recipe) as Array<[ItemId, number]>) {
        if (getItemQty(agent, matId) < needed) {
          canCraft = false;
          break;
        }
      }

      if (!canCraft) continue;

      // Consume materials & reflect material consumption + product supply on MarketLedger
      for (const [matId, needed] of Object.entries(def.recipe) as Array<[ItemId, number]>) {
        removeItemFromInventory(agent, matId, needed);
        world.market.recordSupplyDelta(matId, -needed, false);
      }

      // Skilled crafters occasionally produce +1..+4 gear straight off the anvil
      const craftPlus =
        (def.category === 'Weapon' || def.category === 'Armor') &&
        agent.archetype === 'Crafter' &&
        world.rng.chance(0.42)
          ? world.rng.int(1, Math.min(5, 1 + Math.floor(agent.level / 6)))
          : 0;

      addItemToInventory(agent, itemId, 1, craftPlus);
      world.market.recordSupplyDelta(itemId, 1, false);
      world.triggerEmote(agent, 'gg');
      world.spawnFloatingNumber(
        agent.x,
        agent.y - 0.7,
        craftPlus > 0 ? `+${craftPlus} ${def.name}` : `Crafted ${def.name}`,
        '#38d9f5',
      );
      world.pushMemory(
        agent,
        `Crafted ${craftPlus > 0 ? `+${craftPlus} ` : ''}${def.name}`,
      );
      return itemId;
    }

    // Crafters & Merchants in town can purchase wholesale materials to keep stalls stocked
    if (
      (agent.archetype === 'Crafter' || agent.archetype === 'Merchant') &&
      agent.gold >= 160 &&
      agent.inventoryCount < agent.maxInventory - 3
    ) {
      const mat: ItemId = world.rng.pick(['jelly', 'pelt', 'iron_ore', 'bone']);
      const price = world.market.getPrice(mat);
      const qty = Math.min(3, Math.floor((agent.gold - 80) / Math.max(1, price)));
      if (qty >= 1) {
        agent.gold -= price * qty;
        addItemToInventory(agent, mat, qty);
        world.market.recordSupplyDelta(mat, -qty, true);
      }
    }

    return null;
  }

  /**
   * Finds an unoccupied sidewalk tile in the Root Town Vending Lane.
   */
  findFreeVendingTile(world: WorldState): { x: number; y: number } | null {
    const occupied = new Set<string>();
    for (const stall of world.vendingStalls.values()) {
      occupied.add(`${stall.tileX},${stall.tileY}`);
    }
    const free = VENDING_LANE_TILES.filter((t) => !occupied.has(`${t.x},${t.y}`));
    if (free.length === 0) return null;
    return world.rng.pick(free);
  }

  openStall(world: WorldState, merchant: Agent, tileX: number, tileY: number): boolean {
    // Ensure sidewalk tile wasn't claimed while merchant was walking over
    for (const existing of world.vendingStalls.values()) {
      if (existing.tileX === tileX && existing.tileY === tileY) {
        return false;
      }
    }

    const featured = pickFeaturedSellStack(world, merchant);
    if (!featured) return false;

    const def = MASTER_ITEMS[featured.itemId];
    const plus = featured.plus ?? 0;
    const price = Math.round(world.market.getPrice(featured.itemId) + plus * 55);

    const stall: VendingStall = {
      ownerId: merchant.id,
      tileX,
      tileY,
      itemId: featured.itemId,
      itemName: def.name,
      plus,
      price,
      signText: formatSignboard(def.name, plus, price),
      openedAt: world.simTime,
    };

    merchant.x = tileX + 0.5;
    merchant.y = tileY + 0.5;
    merchant.targetX = merchant.x;
    merchant.targetY = merchant.y;
    merchant.activity = 'vending';
    merchant.stateTimer = world.rng.range(24, 48);
    merchant.objectiveText = `Vending ${stall.signText}`;

    world.vendingStalls.set(merchant.id, stall);
    world.triggerEmote(merchant, 'coin');
    world.pushMemory(merchant, `Opened Vending Stall: ${stall.signText}`);
    return true;
  }

  closeStall(world: WorldState, merchant: Agent): void {
    world.vendingStalls.delete(merchant.id);
    if (merchant.activity === 'vending') {
      merchant.activity = 'wandering';
      merchant.objectiveText = 'Packed up Vending Stall';
    }
  }

  /**
   * Uses SpatialHash to query nearby Vending Stalls and executes a direct
   * peer-to-peer trade if the featured item upgrades the buyer's gear tier
   * or fills a consumable/relic need.
   */
  tryShopNearbyStalls(world: WorldState, buyer: Agent): {
    bought: boolean;
    itemName?: string;
    price?: number;
  } {
    const nearbyVendors = world.agentHash.queryRadius(
      buyer.x,
      buyer.y,
      5.0,
      (a) => a.id !== buyer.id && a.online && a.activity === 'vending',
    );
    if (nearbyVendors.length === 0) return { bought: false };

    for (const vendor of nearbyVendors) {
      const stall = world.vendingStalls.get(vendor.id);
      if (!stall) continue;

      // Browsing emote (/...)
      if (!buyer.emote && world.rng.chance(0.45)) {
        world.triggerEmote(buyer, 'dots');
      }

      if (buyer.gold < stall.price) continue;

      const def = MASTER_ITEMS[stall.itemId];
      let wantsItem = false;

      if (def.category === 'Weapon' && def.tier !== undefined) {
        const betterTier = def.tier > buyer.gear.tier;
        const betterPlus = def.tier === buyer.gear.tier && stall.plus > buyer.gear.plus;
        wantsItem = betterTier || betterPlus;
      } else if (def.category === 'Armor' && def.tier !== undefined) {
        wantsItem = def.tier > buyer.gear.tier;
      } else if (def.category === 'Consumable') {
        wantsItem = getItemQty(buyer, stall.itemId) < 3;
      } else if (def.category === 'Relic') {
        wantsItem = buyer.gold >= stall.price + 100;
      } else if (def.category === 'Material' && buyer.archetype === 'Crafter') {
        wantsItem = buyer.inventoryCount < buyer.maxInventory - 2;
      }

      if (!wantsItem) continue;

      // Execute direct P2P trade
      const removed = removeItemFromInventory(vendor, stall.itemId, 1, stall.plus);
      if (!removed) continue;

      buyer.gold -= stall.price;
      vendor.gold += stall.price;

      // Update buyer gear or inventory
      if (def.category === 'Weapon' && def.tier !== undefined) {
        buyer.gear.weapon = def.name;
        buyer.gear.tier = Math.max(buyer.gear.tier, def.tier);
        buyer.gear.plus = Math.max(buyer.gear.plus, stall.plus);
        const stats = deriveStats(buyer.level, buyer.agentClass, buyer.gear);
        buyer.maxHp = stats.maxHp;
        buyer.atk = stats.atk;
        buyer.def = stats.def;
      } else if (def.category === 'Armor' && def.tier !== undefined) {
        buyer.gear.armor = def.name;
        buyer.gear.tier = Math.max(buyer.gear.tier, def.tier);
        const stats = deriveStats(buyer.level, buyer.agentClass, buyer.gear);
        buyer.maxHp = stats.maxHp;
        buyer.atk = stats.atk;
        buyer.def = stats.def;
      } else {
        addItemToInventory(buyer, stall.itemId, 1, stall.plus);
      }

      // Transfer consigned Named Relic if this stall was holding one
      transferConsignedRelicOnTrade(world, vendor, buyer, stall.itemId);

      // Market ledger records demand consumption -> drives price up
      world.market.recordSupplyDelta(stall.itemId, -1, true);

      // Build affinity between trader pair
      buyer.affinity[vendor.id] = (buyer.affinity[vendor.id] ?? 0) + 3;
      vendor.affinity[buyer.id] = (vendor.affinity[buyer.id] ?? 0) + 3;

      // Emotes & feedback
      world.triggerEmote(vendor, 'coin');
      world.triggerEmote(buyer, 'gg');
      world.spawnFloatingNumber(vendor.x, vendor.y - 0.85, `+${stall.price}g`, '#f5c242');

      const displayName = stall.plus > 0 ? `+${stall.plus} ${def.name}` : def.name;
      world.pushMemory(buyer, `Bought ${displayName} from ${vendor.handle} (${stall.price}g)`);
      world.pushMemory(vendor, `Sold ${displayName} to ${buyer.handle} (+${stall.price}g)`);

      // Refresh or close stall if vendor sold out
      if (countSellableItems(vendor) < 1) {
        this.closeStall(world, vendor);
      }

      return { bought: true, itemName: displayName, price: stall.price };
    }

    return { bought: false };
  }
}

function formatSignboard(name: string, plus: number, price: number): string {
  const shortName =
    name === 'Steel Katana'
      ? 'Katana'
      : name === 'Slime Jelly'
        ? 'Jelly'
        : name === 'Ancient Bone'
          ? 'Bone'
          : name === 'Red Potion'
            ? 'Red Pot'
            : name === 'Blue Potion'
              ? 'Blue Pot'
              : name;
  return plus > 0 ? `[+${plus} ${shortName} ${price}g]` : `[${shortName} ${price}g]`;
}
