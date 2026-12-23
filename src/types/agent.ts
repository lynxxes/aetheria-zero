export type AgentClass =
  | 'Novice'
  | 'Knight'
  | 'Mage'
  | 'Acolyte'
  | 'Merchant'
  | 'Tamer';

export type Archetype =
  | 'Grinder'
  | 'Merchant'
  | 'Crafter'
  | 'Socialite'
  | 'Tamer'
  | 'Pioneer';

export type AgentActivity =
  | 'logging_in'
  | 'logging_out'
  | 'offline'
  | 'idle'
  | 'wandering'
  | 'hunting'
  | 'fighting'
  | 'sitting'
  | 'socializing'
  | 'vending'
  | 'forging'
  | 'shopping'
  | 'wedding'
  | 'dungeon_gathering'
  | 'in_dungeon'
  | 'boss_hunt'
  | 'bounty_hunt'
  | 'skirmish'
  | 'pioneering'
  | 'returning';

export type EmoteType =
  | 'lv'
  | 'swt'
  | 'bang'
  | 'gg'
  | 'dots'
  | 'coin'
  | 'swords'
  | 'zzz';

export type MonsterKind =
  | 'slime'
  | 'wolf'
  | 'goblin'
  | 'skeleton'
  | 'ice_wolf'
  | 'frost_golem';

export interface PetState {
  species: 'Poring' | 'Lunatic' | 'Peco' | 'Imp';
  stage: 'egg' | 'hatchling' | 'adult';
  name: string;
  combatTicks: number;
  x: number;
  y: number;
}

export interface GearLoadout {
  weapon: string;
  armor: string;
  tier: number;
  plus: number;
}

export interface MemoryEntry {
  time: number;
  text: string;
}

import type { InventoryStack } from './economy';

export interface Agent {
  id: string;
  handle: string;
  level: number;
  xp: number;
  xpToNext: number;
  agentClass: AgentClass;
  archetype: Archetype;
  guildTag: string | null;
  spouseId: string | null;
  spouseHandle: string | null;

  /** World position in continuous tile coordinates */
  x: number;
  y: number;
  /** Target tile coordinate */
  targetX: number;
  targetY: number;
  facing: -1 | 1;
  walkPhase: number;
  speed: number;

  /** Combat stats */
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  attackCooldown: number;
  bumpOffsetX: number;
  bumpOffsetY: number;
  hitFlash: number;

  /** Economy & progression */
  gold: number;
  gear: GearLoadout;
  inventory: InventoryStack[];
  inventoryCount: number;
  maxInventory: number;
  pet: PetState | null;
  wanderlust: number;
  affinity: Record<string, number>;
  mvpKills: number;
  hasRoyalCrown?: boolean;
  namedRelicId?: string | null;
  /** Hidden 1.5% rogue trait & crimson Outlaw bounty state */
  isRogue?: boolean;
  outlawFlag?: boolean;
  offenses?: number;
  targetOutlawId?: string | null;

  /** Cosmetic palette tint index (hair/accent variation) */
  tintIndex: number;
  /** Maritime traversal: true while sailing on water in a 16x16 boat */
  inBoat?: boolean;

  /** Activity & AI state */
  activity: AgentActivity;
  objectiveText: string;
  targetMonsterId: string | null;
  targetVendorId: string | null;
  dungeonId: string | null;
  pioneerChunkKey: string | null;
  stateTimer: number;
  sittingDuration: number;
  echoAuraTimer: number;
  beamProgress: number; // 0..1 for login/logout vertical beam
  online: boolean;
  /** Whether agent was simulated off-screen on previous tick */
  wasOffScreen: boolean;
  /** Bucket index for staggered 1.5–3.0s Utility AI scheduling */
  aiBucket: number;
  nextAiAt: number;
  lastStatTickAt: number;
  nextChatAt: number;

  /** Active emote bubble (2.5s duration) */
  emote: EmoteType | null;
  emoteTimer: number;

  /** Recent memory log (ring-capped) */
  memory: MemoryEntry[];
}

export interface Monster {
  id: string;
  kind: MonsterKind;
  name: string;
  level: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  targetX: number;
  targetY: number;
  hp: number;
  maxHp: number;
  atk: number;
  xpReward: number;
  goldReward: number;
  facing: -1 | 1;
  walkPhase: number;
  attackCooldown: number;
  bumpOffsetX: number;
  bumpOffsetY: number;
  hitFlash: number;
  aggroAgentId: string | null;
  alive: boolean;
  respawnTimer: number;
  aiTimer: number;
}
