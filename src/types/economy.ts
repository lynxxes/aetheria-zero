export type ItemId =
  | 'jelly'
  | 'pelt'
  | 'iron_ore'
  | 'bone'
  | 'red_pot'
  | 'blue_pot'
  | 'iron_blade'
  | 'wolf_cloak'
  | 'steel_katana'
  | 'runic_robe'
  | 'slime_card'
  | 'wolf_card'
  | 'royal_jelly_crown'
  | 'fang_of_fenrir'
  | 'golem_core'
  | 'lich_phylactery'
  | 'abyssal_pearl'
  | 'trident_shard'
  | 'exotic_herb';

export type ItemCategory = 'Material' | 'Consumable' | 'Weapon' | 'Armor' | 'Relic';

export interface ItemDefinition {
  id: ItemId;
  name: string;
  category: ItemCategory;
  basePrice: number;
  targetStock: number;
  tier?: number;
  recipe?: Partial<Record<ItemId, number>>;
  rare?: boolean;
}

export interface InventoryStack {
  itemId: ItemId;
  qty: number;
  plus?: number;
}

export interface MarketEntry {
  itemId: ItemId;
  currentStock: number;
  targetStock: number;
  basePrice: number;
  currentPrice: number;
  lastDelta: number; // +1 rising, -1 falling, 0 stable
  totalTraded: number;
}

export interface VendingStall {
  ownerId: string;
  tileX: number;
  tileY: number;
  itemId: ItemId;
  itemName: string;
  plus: number;
  price: number;
  signText: string;
  openedAt: number;
}

export interface GuildRecord {
  id: string;
  name: string;
  foundedAt: number;
  founderIds: string[];
  memberCount: number;
}

export interface ActiveWedding {
  id: string;
  partnerAId: string;
  partnerBId: string;
  partnerAHandle: string;
  partnerBHandle: string;
  tileX: number;
  tileY: number;
  startedAt: number;
  duration: number;
}

export const MASTER_ITEMS: Record<ItemId, ItemDefinition> = {
  jelly: {
    id: 'jelly',
    name: 'Slime Jelly',
    category: 'Material',
    basePrice: 8,
    targetStock: 40,
  },
  pelt: {
    id: 'pelt',
    name: 'Wolf Pelt',
    category: 'Material',
    basePrice: 18,
    targetStock: 30,
  },
  iron_ore: {
    id: 'iron_ore',
    name: 'Raw Iron',
    category: 'Material',
    basePrice: 25,
    targetStock: 28,
  },
  bone: {
    id: 'bone',
    name: 'Ancient Bone',
    category: 'Material',
    basePrice: 40,
    targetStock: 22,
  },
  red_pot: {
    id: 'red_pot',
    name: 'Red Potion',
    category: 'Consumable',
    basePrice: 15,
    targetStock: 35,
    recipe: { jelly: 2 },
  },
  blue_pot: {
    id: 'blue_pot',
    name: 'Blue Potion',
    category: 'Consumable',
    basePrice: 30,
    targetStock: 20,
    recipe: { jelly: 2, bone: 1 },
  },
  iron_blade: {
    id: 'iron_blade',
    name: 'Iron Blade',
    category: 'Weapon',
    basePrice: 120,
    targetStock: 10,
    tier: 1,
    recipe: { iron_ore: 3 },
  },
  wolf_cloak: {
    id: 'wolf_cloak',
    name: 'Wolf Cloak',
    category: 'Armor',
    basePrice: 110,
    targetStock: 10,
    tier: 1,
    recipe: { pelt: 4 },
  },
  steel_katana: {
    id: 'steel_katana',
    name: 'Steel Katana',
    category: 'Weapon',
    basePrice: 380,
    targetStock: 6,
    tier: 2,
    recipe: { iron_ore: 6, bone: 2 },
  },
  runic_robe: {
    id: 'runic_robe',
    name: 'Runic Robe',
    category: 'Armor',
    basePrice: 360,
    targetStock: 6,
    tier: 2,
    recipe: { pelt: 5, bone: 3 },
  },
  slime_card: {
    id: 'slime_card',
    name: 'Slime Card',
    category: 'Relic',
    basePrice: 850,
    targetStock: 2,
    rare: true,
  },
  wolf_card: {
    id: 'wolf_card',
    name: 'Wolf Card',
    category: 'Relic',
    basePrice: 1400,
    targetStock: 2,
    rare: true,
  },
  royal_jelly_crown: {
    id: 'royal_jelly_crown',
    name: 'Royal Jelly Crown',
    category: 'Relic',
    basePrice: 2400,
    targetStock: 1,
    rare: true,
  },
  fang_of_fenrir: {
    id: 'fang_of_fenrir',
    name: 'Fang of Fenrir',
    category: 'Weapon',
    basePrice: 3800,
    targetStock: 1,
    tier: 3,
    rare: true,
  },
  golem_core: {
    id: 'golem_core',
    name: 'Golem Core',
    category: 'Armor',
    basePrice: 4200,
    targetStock: 1,
    tier: 3,
    rare: true,
  },
  lich_phylactery: {
    id: 'lich_phylactery',
    name: 'Lich Phylactery',
    category: 'Relic',
    basePrice: 6500,
    targetStock: 1,
    rare: true,
  },
  abyssal_pearl: {
    id: 'abyssal_pearl',
    name: 'Abyssal Pearl',
    category: 'Relic',
    basePrice: 1150,
    targetStock: 4,
    rare: true,
  },
  trident_shard: {
    id: 'trident_shard',
    name: 'Trident Shard',
    category: 'Weapon',
    basePrice: 1850,
    targetStock: 2,
    tier: 3,
    rare: true,
  },
  exotic_herb: {
    id: 'exotic_herb',
    name: 'Exotic Herb',
    category: 'Material',
    basePrice: 55,
    targetStock: 18,
  },
};

export const MASTER_ITEM_IDS = Object.keys(MASTER_ITEMS) as ItemId[];
