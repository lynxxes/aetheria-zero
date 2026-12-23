import type {
  Agent,
  AgentClass,
  Archetype,
  GearLoadout,
  Monster,
  MonsterKind,
  PetState,
} from '../types/agent';
import type { ItemId } from '../types/economy';
import { AGENT_TINTS } from '../render/Palette';
import {
  ROOT_SPAWN_POINTS,
  SOUTH_GATE_LAWN_BOUNDS,
  VENDING_LANE_TILES,
} from '../world/RootTownGen';
import { addItemToInventory } from './EconomySystem';
import type { WorldState } from './WorldState';

const HANDLE_PREFIXES = [
  'Kael', 'Sora', 'Kite', 'Mina', 'Balmung', 'Tsukasa', 'Lyra', 'Riku',
  'Vex', 'Airi', 'Nyx', 'Orin', 'Tama', 'Ren', 'Yuki', 'Dante',
  'Freya', 'Miro', 'Hana', 'Zed', 'Ciel', 'Auron', 'Nora', 'Kuro',
  'Shiro', 'Elk', 'Mia', 'Piros', 'Garde', 'Valk', 'Poring', 'Rune',
  'Loki', 'Iris', 'Bram', 'Kira', 'Sable', 'Toby', 'Faye', 'Odin',
  'Reno', 'Yuna', 'Eris', 'Wren', 'Nova', 'Jinx', 'Sera', 'Echo',
];

const HANDLE_SUFFIXES = [
  '', '', '', '_99', '04', '_RO', 'Blade', 'Heal', 'X', '_Zero',
  'Craft', 'Mist', 'Star', 'Wing', '77', 'II', 'Knight', 'Zen',
  'Fox', 'Byte', '_EX', 'Soul', 'Dot', 'V',
];

const STARTER_GUILDS = [
  'Iron Vanguard',
  'Lunar Echo',
  'South Gate Co.',
  'Twilight Order',
];

const WEAPONS_BY_CLASS: Record<AgentClass, string[]> = {
  Novice: ['Oak Knife', 'Iron Blade', 'Steel Katana'],
  Knight: ['Iron Blade', 'Bastard Sword', 'Steel Katana', 'Balmung Replica'],
  Mage: ['Ash Rod', 'Arc Wand', 'Soul Staff', 'Chrono Rod'],
  Acolyte: ['Wooden Mace', 'Flail', 'Chain Mace', 'Grand Cross'],
  Merchant: ['Hand Axe', 'Iron Blade', 'Two-Hand Axe', 'Golden Cleaver'],
  Tamer: ['Hunter Bow', 'Composite Bow', 'Falcon Whip', 'Sylph Bow'],
};

const ARMORS_BY_TIER = [
  'Cotton Shirt',
  'Wolf Cloak',
  'Runic Robe',
  'Aether Coat',
];

export function xpRequiredForLevel(level: number): number {
  return Math.round(45 + level * level * 14);
}

export function deriveStats(
  level: number,
  agentClass: AgentClass,
  gear: GearLoadout,
  adultPetBoost = false,
  hasRoyalCrown = false,
) {
  const hpMult =
    (agentClass === 'Knight' ? 1.35 : agentClass === 'Mage' ? 0.85 : 1.0) *
    (adultPetBoost ? 1.1 : 1.0) *
    (hasRoyalCrown ? 1.2 : 1.0);
  const atkMult =
    (agentClass === 'Mage' || agentClass === 'Knight' ? 1.2 : 1.0) *
    (adultPetBoost ? 1.1 : 1.0);
  const defMult = adultPetBoost ? 1.1 : 1.0;

  const maxHp = Math.round((55 + level * 14 + gear.tier * 12) * hpMult);
  const atk = Math.round((7 + level * 2.1 + gear.tier * 3 + gear.plus * 1.8) * atkMult);
  const def = Math.round((2 + level * 0.8 + gear.tier * 2 + gear.plus * 0.6) * defMult);
  return { maxHp, atk, def };
}

export function pickClassForArchetype(
  archetype: Archetype,
  level: number,
  roll: number,
): AgentClass {
  if (level < 6) return 'Novice';
  switch (archetype) {
    case 'Merchant':
      return 'Merchant';
    case 'Crafter':
      return roll < 0.65 ? 'Merchant' : 'Knight';
    case 'Tamer':
      return 'Tamer';
    case 'Socialite':
      return roll < 0.55 ? 'Acolyte' : 'Mage';
    case 'Pioneer':
      return roll < 0.5 ? 'Tamer' : 'Knight';
    case 'Grinder':
    default:
      if (roll < 0.45) return 'Knight';
      if (roll < 0.8) return 'Mage';
      return 'Acolyte';
  }
}

export function createGear(
  agentClass: AgentClass,
  level: number,
  roll: number,
): GearLoadout {
  const weapons = WEAPONS_BY_CLASS[agentClass];
  const tier = Math.min(weapons.length - 1, Math.floor(level / 10));
  const plus = Math.min(5, Math.floor(roll * Math.min(4, 1 + level / 8)));
  return {
    weapon: weapons[tier],
    armor: ARMORS_BY_TIER[Math.min(ARMORS_BY_TIER.length - 1, tier)],
    tier: tier + 1,
    plus,
  };
}

export function promoteAgentIfEligible(world: WorldState, agent: Agent): void {
  if (agent.agentClass !== 'Novice' || agent.level < 6) return;
  const nextClass = pickClassForArchetype(
    agent.archetype,
    agent.level,
    world.rng.next(),
  );
  if (nextClass === 'Novice') return;

  agent.agentClass = nextClass;
  const weapons = WEAPONS_BY_CLASS[nextClass];
  agent.gear.weapon = weapons[Math.min(weapons.length - 1, agent.gear.tier - 1)];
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
  world.spawnFloatingNumber(agent.x, agent.y - 0.8, `JOB: ${nextClass.toUpperCase()}!`, '#38d9f5', true);
  world.pushMemory(agent, `Promoted from Novice to ${nextClass}!`);
}

let dynamicAgentCounter = 500;

/**
 * Spawns a fresh Level 1 Novice (used on Lv.99 Legacy Retirement and Frontier Outpost growth).
 */
export function spawnFreshNovice(
  world: WorldState,
  spawnX: number,
  spawnY: number,
): Agent {
  const archetypes: Archetype[] = ['Grinder', 'Merchant', 'Crafter', 'Socialite', 'Tamer', 'Pioneer'];
  const archetype = world.rng.pick(archetypes);
  const handle = `${world.rng.pick(HANDLE_PREFIXES)}${world.rng.pick(HANDLE_SUFFIXES)}_${dynamicAgentCounter % 99}`;
  const gear = createGear('Novice', 1, 0);
  const stats = deriveStats(1, 'Novice', gear);
  const safe = world.chunks.findNearestWalkableTile(spawnX, spawnY, 5);

  const novice: Agent = {
    id: `agent-new-${dynamicAgentCounter++}`,
    handle,
    level: 1,
    xp: 0,
    xpToNext: xpRequiredForLevel(1),
    agentClass: 'Novice',
    archetype,
    guildTag: null,
    spouseId: null,
    spouseHandle: null,
    x: safe.x,
    y: safe.y,
    targetX: safe.x,
    targetY: safe.y,
    facing: 1,
    walkPhase: 0,
    speed: world.rng.range(2.3, 2.8),
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    atk: stats.atk,
    def: stats.def,
    attackCooldown: 0,
    bumpOffsetX: 0,
    bumpOffsetY: 0,
    hitFlash: 0,
    gold: 60,
    gear,
    inventory: [{ itemId: 'red_pot', qty: 1 }],
    inventoryCount: 1,
    maxInventory: 18,
    pet: null,
    wanderlust: world.rng.range(0.2, 0.95),
    affinity: {},
    mvpKills: 0,
    isRogue: archetype === 'Grinder' && world.rng.chance(0.015),
    tintIndex: dynamicAgentCounter % AGENT_TINTS.length,
    activity: 'logging_in',
    objectiveText: 'Fresh Lv.1 Novice logging in',
    targetMonsterId: null,
    targetVendorId: null,
    dungeonId: null,
    pioneerChunkKey: null,
    stateTimer: 4,
    sittingDuration: 0,
    echoAuraTimer: 0,
    beamProgress: 0,
    online: true,
    wasOffScreen: false,
    aiBucket: dynamicAgentCounter % 15,
    nextAiAt: world.simTime + world.rng.range(1.5, 3.0),
    lastStatTickAt: world.simTime,
    nextChatAt: world.simTime + world.rng.range(6, 16),
    emote: null,
    emoteTimer: 0,
    memory: [{ time: world.simTime, text: 'Entered AETHERIA: ZERO as a Level 1 Novice' }],
  };

  world.spawnLightBeam(safe.x, safe.y, 'login');
  world.agents.push(novice);
  return novice;
}

/**
 * Populates the initial 100 autonomous agents with real Phase 2 inventories,
 * starter guilds, affinity pairs, active Vending Lane merchants, and field monsters.
 */
export function populateInitialWorld(world: WorldState, agentCount = 150): void {
  // Register starter guilds
  for (const name of STARTER_GUILDS) {
    world.guilds.set(name, {
      id: `guild-${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
      name,
      foundedAt: 0,
      founderIds: [],
      memberCount: 0,
    });
  }

  const usedHandles = new Set<string>();
  const archetypes: Archetype[] = [
    'Grinder',
    'Grinder',
    'Grinder',
    'Socialite',
    'Socialite',
    'Merchant',
    'Merchant',
    'Crafter',
    'Tamer',
    'Pioneer',
  ];

  let initialVendorsPlaced = 0;

  for (let i = 0; i < agentCount; i++) {
    let handle = '';
    for (let tries = 0; tries < 20; tries++) {
      const candidate =
        world.rng.pick(HANDLE_PREFIXES) + world.rng.pick(HANDLE_SUFFIXES);
      if (!usedHandles.has(candidate)) {
        handle = candidate;
        usedHandles.add(candidate);
        break;
      }
    }
    if (!handle) handle = `Watcher_${i + 1}`;

    const isLegendCandidate = i === 149;
    const archetype = isLegendCandidate
      ? 'Grinder'
      : i >= 6 && i < 12
        ? 'Merchant'
        : world.rng.pick(archetypes);
    const level = isLegendCandidate
      ? 99
      : i < 26
        ? world.rng.int(1, 5)
        : i < 105
          ? world.rng.int(6, 19)
          : world.rng.int(20, 34);

    const agentClass = isLegendCandidate
      ? 'Knight'
      : pickClassForArchetype(archetype, level, world.rng.next());
    const gear = createGear(agentClass, level, world.rng.next());

    let rawX = 16;
    let rawY = 16;
    let initialActivity: Agent['activity'] = 'wandering';
    let objectiveText = 'Exploring Root Town plaza';
    let openInitialStallAt: { x: number; y: number } | null = null;

    if (i < 5) {
      const pad = world.rng.pick(ROOT_SPAWN_POINTS);
      rawX = pad.x;
      rawY = pad.y;
      initialActivity = 'logging_in';
      objectiveText = 'Connecting to AETHERIA: ZERO';
    } else if (archetype === 'Merchant' && initialVendorsPlaced < 6) {
      const tile = VENDING_LANE_TILES[initialVendorsPlaced * 2];
      rawX = tile.x + 0.5;
      rawY = tile.y + 0.5;
      initialActivity = 'vending';
      objectiveText = 'Opening Vending Lane stall';
      openInitialStallAt = tile;
      initialVendorsPlaced++;
    } else if (archetype === 'Socialite' || (i % 5 === 0 && level < 10)) {
      rawX = world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minX + 1, SOUTH_GATE_LAWN_BOUNDS.maxX - 1);
      rawY = world.rng.range(SOUTH_GATE_LAWN_BOUNDS.minY + 0.5, SOUTH_GATE_LAWN_BOUNDS.maxY - 0.5);
      initialActivity = 'sitting';
      objectiveText = 'Resting on South Gate Lawn';
    } else if (archetype === 'Grinder' && i % 2 === 0 && !isLegendCandidate) {
      const zone = i % 4;
      if (zone === 0) {
        rawX = world.rng.range(7, 25);
        rawY = world.rng.range(35, 52);
      } else if (zone === 1) {
        rawX = world.rng.range(35, 54);
        rawY = world.rng.range(6, 26);
      } else if (zone === 2) {
        rawX = world.rng.range(-22, -4);
        rawY = world.rng.range(6, 26);
      } else {
        rawX = world.rng.range(7, 25);
        rawY = world.rng.range(-20, -5);
      }
      initialActivity = 'hunting';
      objectiveText = 'Patrolling monster field';
    } else {
      rawX = world.rng.range(5, 27);
      rawY = world.rng.range(10, 21);
      initialActivity = 'wandering';
      objectiveText =
        archetype === 'Merchant'
          ? 'Scouting Vending Lane prices'
          : isLegendCandidate
            ? 'Veteran legend strolling Mac Anu Plaza'
            : 'Strolling through Mac Anu Plaza';
    }

    const pos = openInitialStallAt
      ? { x: openInitialStallAt.x + 0.5, y: openInitialStallAt.y + 0.5 }
      : world.chunks.findNearestWalkableTile(rawX, rawY, 8);

    const petStage: 'egg' | 'hatchling' | 'adult' =
      level >= 22 ? 'adult' : level >= 10 ? 'hatchling' : 'egg';
    const petTicks =
      petStage === 'adult'
        ? world.rng.int(410, 620)
        : petStage === 'hatchling'
          ? world.rng.int(120, 380)
          : world.rng.int(0, 85);

    const pet: PetState | null =
      agentClass === 'Tamer' || (level >= 14 && world.rng.chance(0.24))
        ? {
            species: world.rng.pick(['Poring', 'Lunatic', 'Peco', 'Imp']),
            stage: petStage,
            name: world.rng.pick(['Mochi', 'Pip', 'Lumi', 'Bibi', 'Neko', 'Dot']),
            combatTicks: petTicks,
            x: pos.x - 0.8,
            y: pos.y + 0.25,
          }
        : null;

    const stats = deriveStats(level, agentClass, gear, pet?.stage === 'adult', false);

    const guildTag =
      level >= 9 && world.rng.chance(0.45) ? world.rng.pick(STARTER_GUILDS) : null;
    if (guildTag) {
      const rec = world.guilds.get(guildTag);
      if (rec) rec.memberCount++;
    }

    const agent: Agent = {
      id: `agent-${i + 1}`,
      handle: isLegendCandidate ? 'Balmung_Zero' : handle,
      level,
      xp: world.rng.int(0, Math.floor(xpRequiredForLevel(level) * 0.7)),
      xpToNext: xpRequiredForLevel(level),
      agentClass,
      archetype,
      guildTag,
      spouseId: null,
      spouseHandle: null,
      x: pos.x,
      y: pos.y,
      targetX: pos.x,
      targetY: pos.y,
      facing: world.rng.chance(0.5) ? 1 : -1,
      walkPhase: world.rng.range(0, Math.PI * 2),
      speed: world.rng.range(2.2, 2.9),
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      atk: stats.atk,
      def: stats.def,
      attackCooldown: 0,
      bumpOffsetX: 0,
      bumpOffsetY: 0,
      hitFlash: 0,
      gold: world.rng.int(120, 420 + level * 45),
      gear,
      inventory: [],
      inventoryCount: 0,
      maxInventory: 18,
      pet,
      wanderlust: world.rng.range(0.15, 0.95),
      affinity: {},
      mvpKills: isLegendCandidate ? 1 : 0,
      isRogue: !isLegendCandidate && archetype === 'Grinder' && world.rng.chance(0.015),
      tintIndex: i % AGENT_TINTS.length,
      activity: initialActivity,
      objectiveText,
      targetMonsterId: null,
      targetVendorId: null,
      dungeonId: null,
      pioneerChunkKey: null,
      stateTimer: world.rng.range(4.0, 14.0),
      sittingDuration: initialActivity === 'sitting' ? world.rng.range(2, 9) : 0,
      echoAuraTimer: 0,
      beamProgress: initialActivity === 'logging_in' ? 0 : 1,
      online: true,
      wasOffScreen: false,
      aiBucket: i % 15,
      nextAiAt: world.rng.range(0.4, 2.8),
      lastStatTickAt: 0,
      nextChatAt: world.rng.range(2.0, 14.0),
      emote: null,
      emoteTimer: 0,
      memory: [
        {
          time: 0,
          text:
            initialActivity === 'sitting'
              ? 'Sat down on South Gate Lawn'
              : isLegendCandidate
                ? 'Lv.99 Veteran contemplating retirement'
                : `Logged into Root Town as Lv.${level} ${agentClass}`,
        },
      ],
    };

    // Seed authentic inventories from Master Item Table
    seedAgentInventory(world, agent, Boolean(openInitialStallAt));

    if (openInitialStallAt) {
      const top = agent.inventory[0];
      if (top) {
        const plus = top.plus ?? 0;
        const price = Math.round(world.market.getPrice(top.itemId) + plus * 55);
        const itemName =
          top.itemId === 'steel_katana'
            ? 'Steel Katana'
            : top.itemId === 'iron_blade'
              ? 'Iron Blade'
              : top.itemId === 'wolf_cloak'
                ? 'Wolf Cloak'
                : top.itemId === 'runic_robe'
                  ? 'Runic Robe'
                  : top.itemId === 'slime_card'
                    ? 'Slime Card'
                    : 'Red Potion';
        const shortName =
          itemName === 'Steel Katana' ? 'Katana' : itemName === 'Red Potion' ? 'Red Pot' : itemName;
        const signText = plus > 0 ? `[+${plus} ${shortName} ${price}g]` : `[${shortName} ${price}g]`;
        world.vendingStalls.set(agent.id, {
          ownerId: agent.id,
          tileX: openInitialStallAt.x,
          tileY: openInitialStallAt.y,
          itemId: top.itemId,
          itemName,
          plus,
          price,
          signText,
          openedAt: 0,
        });
        agent.objectiveText = `Vending ${signText}`;
        agent.stateTimer = world.rng.range(30, 60);
      }
    }

    if (initialActivity === 'logging_in') {
      world.spawnLightBeam(pos.x, pos.y, 'login');
    }

    world.agents.push(agent);
  }

  // Seed a few existing warm friendships so guilds & weddings emerge organically soon after boot
  for (let i = 0; i < 12; i++) {
    const a = world.agents[12 + i * 2];
    const b = world.agents[13 + i * 2];
    if (a && b) {
      const baseAff = i === 0 ? 18 : world.rng.int(8, 16);
      a.affinity[b.id] = baseAff;
      b.affinity[a.id] = baseAff;
      if (i === 0) {
        // Give one close pair near-wedding savings so watchers see a Plaza Wedding organically
        a.gold = Math.max(a.gold, 620);
        b.gold = Math.max(b.gold, 620);
      }
    }
  }

  // Seed initial Server Ticker bootstrap entries pointing at real town landmarks
  world.recordEvent('Server shard AETHERIA: ZERO online — Root Town open', 16, 15, 'system');
  world.recordEvent('Vending Lane open along Mac Anu Boulevard', 8, 14, 'social');

  spawnFieldMonsters(world);
}

function seedAgentInventory(
  world: WorldState,
  agent: Agent,
  isInitialVendor: boolean,
): void {
  // Everyone starts with a Red Potion or two for field survival
  addItemToInventory(agent, 'red_pot', world.rng.int(1, 2));

  if (isInitialVendor || agent.archetype === 'Merchant') {
    const goods: ItemId[] = [
      'steel_katana',
      'iron_blade',
      'wolf_cloak',
      'runic_robe',
      'blue_pot',
      'red_pot',
    ];
    const featured = world.rng.pick(goods);
    const plus =
      featured === 'steel_katana' || featured === 'iron_blade'
        ? world.rng.int(1, 5)
        : 0;
    // Place featured high-value item first for immediate stall display
    agent.inventory.unshift({
      itemId: featured,
      qty: featured === 'red_pot' || featured === 'blue_pot' ? 4 : 2,
      plus: plus > 0 ? plus : undefined,
    });
    addItemToInventory(agent, world.rng.pick(['jelly', 'pelt', 'iron_ore']), world.rng.int(2, 4));
    return;
  }

  if (agent.archetype === 'Crafter') {
    addItemToInventory(agent, 'iron_ore', world.rng.int(3, 6));
    addItemToInventory(agent, 'pelt', world.rng.int(2, 5));
    addItemToInventory(agent, 'jelly', world.rng.int(2, 4));
    if (agent.level >= 10) addItemToInventory(agent, 'bone', world.rng.int(1, 3));
    return;
  }

  // Grinders / Socialites / Tamers hold small drops
  addItemToInventory(agent, world.rng.pick(['jelly', 'pelt', 'iron_ore']), world.rng.int(1, 3));
}

interface FieldSpec {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  count: number;
  kinds: MonsterKind[];
  levelRange: [number, number];
}

const MONSTER_TEMPLATES: Record<
  MonsterKind,
  { name: string; hpBase: number; atkBase: number; xpBase: number; goldBase: number }
> = {
  slime: { name: 'Pink Slime', hpBase: 32, atkBase: 5, xpBase: 26, goldBase: 14 },
  wolf: { name: 'Steppe Wolf', hpBase: 58, atkBase: 9, xpBase: 48, goldBase: 26 },
  goblin: { name: 'Woods Goblin', hpBase: 76, atkBase: 12, xpBase: 68, goldBase: 38 },
  skeleton: { name: 'Ruin Skeleton', hpBase: 112, atkBase: 17, xpBase: 104, goldBase: 56 },
  ice_wolf: { name: 'Ice Wolf', hpBase: 160, atkBase: 25, xpBase: 165, goldBase: 88 },
  frost_golem: { name: 'Frost Golem', hpBase: 250, atkBase: 34, xpBase: 240, goldBase: 130 },
};

export function spawnFieldMonsters(world: WorldState): void {
  const fields: FieldSpec[] = [
    { minX: 4, maxX: 28, minY: 34, maxY: 58, count: 20, kinds: ['slime', 'slime', 'wolf'], levelRange: [1, 5] },
    { minX: 35, maxX: 59, minY: 4, maxY: 28, count: 18, kinds: ['wolf', 'goblin', 'goblin'], levelRange: [5, 11] },
    { minX: -27, maxX: -4, minY: 4, maxY: 28, count: 16, kinds: ['slime', 'wolf'], levelRange: [2, 8] },
    { minX: 4, maxX: 28, minY: -26, maxY: -4, count: 16, kinds: ['goblin', 'skeleton', 'skeleton'], levelRange: [9, 16] },
    // Snow Lands / Frozen Keep (0, -2)
    { minX: 6, maxX: 26, minY: -56, maxY: -38, count: 12, kinds: ['ice_wolf', 'ice_wolf', 'frost_golem'], levelRange: [34, 46] },
    // Rainforest Ziggurat (1, 1)
    { minX: 38, maxX: 58, minY: 38, maxY: 58, count: 10, kinds: ['wolf', 'goblin', 'skeleton'], levelRange: [28, 40] },
    // Sunken Water Temple (-2, 0)
    { minX: -52, maxX: -44, minY: 12, maxY: 20, count: 8, kinds: ['slime', 'frost_golem', 'skeleton'], levelRange: [44, 54] },
  ];

  let monsterIdx = 1;
  for (const field of fields) {
    for (let i = 0; i < field.count; i++) {
      const rx = world.rng.range(field.minX, field.maxX);
      const ry = world.rng.range(field.minY, field.maxY);
      const pos = world.chunks.findNearestWalkableTile(rx, ry, 8);
      const kind = world.rng.pick(field.kinds);
      const tpl = MONSTER_TEMPLATES[kind];
      const level = world.rng.int(field.levelRange[0], field.levelRange[1]);
      const maxHp = Math.round(tpl.hpBase + level * 9);

      const monster: Monster = {
        id: `mon-${monsterIdx++}`,
        kind,
        name: tpl.name,
        level,
        x: pos.x,
        y: pos.y,
        homeX: pos.x,
        homeY: pos.y,
        targetX: pos.x,
        targetY: pos.y,
        hp: maxHp,
        maxHp,
        atk: Math.round(tpl.atkBase + level * 1.5),
        xpReward: Math.round(tpl.xpBase + level * 8),
        goldReward: Math.round(tpl.goldBase + level * 5),
        facing: world.rng.chance(0.5) ? 1 : -1,
        walkPhase: world.rng.range(0, Math.PI * 2),
        attackCooldown: 0,
        bumpOffsetX: 0,
        bumpOffsetY: 0,
        hitFlash: 0,
        aggroAgentId: null,
        alive: true,
        respawnTimer: 0,
        aiTimer: world.rng.range(0.5, 2.5),
      };
      world.monsters.push(monster);
    }
  }
}
