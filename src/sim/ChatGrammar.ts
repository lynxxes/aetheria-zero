import type { Agent } from '../types/agent';
import { MASTER_ITEMS, MASTER_ITEM_IDS, type ItemId } from '../types/economy';
import { SOUTH_GATE_LAWN_BOUNDS } from '../world/RootTownGen';
import type { WorldState } from './WorldState';

const HANGOUT_TEMPLATES = [
  'Anyone else lagging near the Chaos Gate?',
  'Finally hit Lv.{level}, time to rest.',
  'This lawn never changes.',
  'Looking for a chill guild, no drama.',
  'Did {target} just log off? We were about to run.',
  'brb grabbing water',
] as const;

const LFG_TEMPLATES = [
  'LFG {zone} — Lv.{level} {class} ready!',
  'Need Acolyte for {zone}, fast run.',
  '1 more for {zone}, sharing drops.',
  'Anyone hunting {monster}s?',
] as const;

const MARKET_TEMPLATES = [
  'WTS {item} {price}g — check my stall!',
  'WTB {item}, paying {price}g.',
  'Prices on {item} are wild today.',
  'Just snagged a {item} for {price}g, steal.',
] as const;

const SOCIAL_TEMPLATES = [
  'Grats on Lv.{level}, {target}!',
  'Join <{guild}>! Active grinders & crafters.',
  'Wedding starting in the Plaza! Congrats!',
  'gg!',
  'ty for heals!',
] as const;

const RUMOR_TEMPLATES = [
  'Saw a weird flickering tile past the East Woods...',
  'Who is that hooded player standing by the ruins?',
  "I swear that NPC wasn't there yesterday.",
] as const;

const ZONES = [
  'Poring Meadow',
  'East Woods',
  'North Ruins',
  'West Steppe',
] as const;

const MONSTERS = [
  'Pink Slime',
  'Steppe Wolf',
  'Woods Goblin',
  'Ruin Skeleton',
] as const;

export interface ChatContextOverrides {
  pool?: 'hangout' | 'lfg' | 'market' | 'social' | 'wedding' | 'bought';
  item?: string;
  price?: number;
  target?: string;
  level?: number;
}

/**
 * Offline template-based grammar engine for town speech bubbles.
 * Enforces viewport check, max 4 simultaneous bubbles, 12–25s per-agent cooldown,
 * and 3% rare liminal .hack// rumors.
 */
export function tryEmitAgentChat(
  world: WorldState,
  agent: Agent,
  overrides?: ChatContextOverrides,
): boolean {
  if (!agent.online || agent.activity === 'offline') return false;
  if (world.simTime < agent.nextChatAt) return false;
  if (world.speechBubbles.length >= 4) return false;
  if (!world.isInsideViewport(agent.x, agent.y, 0.5)) return false;

  // Rare 3% liminal .hack// rumor override (unless forced wedding/purchase line)
  if (!overrides?.pool && world.rng.chance(0.03)) {
    const rumor = world.rng.pick(RUMOR_TEMPLATES);
    return world.spawnSpeechBubble(agent, rumor, true);
  }

  let template: string;
  const inSouthLawn =
    agent.y >= SOUTH_GATE_LAWN_BOUNDS.minY - 1 &&
    agent.y <= SOUTH_GATE_LAWN_BOUNDS.maxY + 2;
  const nearVendingLane =
    agent.y >= 11 && agent.y <= 18 && (agent.x <= 11 || agent.x >= 20);
  const nearPlaza =
    agent.x >= 10 && agent.x <= 22 && agent.y >= 9 && agent.y <= 21;

  if (overrides?.pool === 'wedding') {
    template = 'Wedding starting in the Plaza! Congrats!';
  } else if (overrides?.pool === 'bought') {
    template = 'Just snagged a {item} for {price}g, steal.';
  } else if (overrides?.pool === 'market' || agent.activity === 'vending' || nearVendingLane) {
    if (agent.activity === 'vending') {
      template = world.rng.chance(0.75)
        ? MARKET_TEMPLATES[0]
        : MARKET_TEMPLATES[2];
    } else {
      template = world.rng.pick(MARKET_TEMPLATES.slice(1));
    }
  } else if (overrides?.pool === 'hangout' || agent.activity === 'sitting' || inSouthLawn) {
    template = world.rng.pick(HANGOUT_TEMPLATES);
  } else if (overrides?.pool === 'social' || (agent.guildTag && world.rng.chance(0.28))) {
    const pool = world.activeWedding
      ? SOCIAL_TEMPLATES
      : [SOCIAL_TEMPLATES[0], SOCIAL_TEMPLATES[1], SOCIAL_TEMPLATES[3], SOCIAL_TEMPLATES[4]];
    template = world.rng.pick(pool);
  } else if (overrides?.pool === 'lfg' || nearPlaza) {
    template = world.rng.pick(LFG_TEMPLATES);
  } else {
    template = world.rng.pick(HANGOUT_TEMPLATES);
  }

  const filled = resolveTokens(world, agent, template, overrides);
  return world.spawnSpeechBubble(agent, filled, false);
}

function resolveTokens(
  world: WorldState,
  agent: Agent,
  template: string,
  overrides?: ChatContextOverrides,
): string {
  // Determine best item & price from stall, inventory, or market ledger
  const stall = world.vendingStalls.get(agent.id);
  let itemName = overrides?.item;
  let itemPrice = overrides?.price;

  if (!itemName) {
    if (stall) {
      itemName = stall.plus > 0 ? `+${stall.plus} ${stall.itemName}` : stall.itemName;
      itemPrice = stall.price;
    } else if (agent.inventory.length > 0) {
      const stack = agent.inventory[0];
      const def = MASTER_ITEMS[stack.itemId];
      itemName = stack.plus ? `+${stack.plus} ${def.name}` : def.name;
      itemPrice = world.market.getPrice(stack.itemId) + (stack.plus ?? 0) * 55;
    } else {
      const id: ItemId = world.rng.pick(MASTER_ITEM_IDS);
      itemName = MASTER_ITEMS[id].name;
      itemPrice = world.market.getPrice(id);
    }
  }
  if (itemPrice === undefined) {
    itemPrice = 120;
  }

  // Pick a relevant nearby target handle or recent offline player
  let targetHandle = overrides?.target;
  if (!targetHandle) {
    if (template.includes('log off')) {
      targetHandle = world.lastLoggedOutHandle;
    } else {
      const neighbor = world.agentHash.findNearest(
        agent.x,
        agent.y,
        6,
        (other) => other.id !== agent.id && other.online,
      );
      targetHandle = neighbor ? neighbor.handle : world.lastLoggedOutHandle;
    }
  }

  const guildName = agent.guildTag ?? 'Iron Vanguard';
  const zone = world.rng.pick(ZONES);
  const monster = world.rng.pick(MONSTERS);
  const level = overrides?.level ?? agent.level;

  return template
    .replaceAll('{item}', itemName)
    .replaceAll('{price}', String(itemPrice))
    .replaceAll('{zone}', zone)
    .replaceAll('{monster}', monster)
    .replaceAll('{target}', targetHandle)
    .replaceAll('{guild}', guildName)
    .replaceAll('{level}', String(level))
    .replaceAll('{class}', agent.agentClass);
}
