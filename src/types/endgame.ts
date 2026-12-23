export type DungeonPrefix =
  | 'Hidden'
  | 'Forgotten'
  | 'Shattered'
  | 'Silent'
  | 'Corrupted';

export type DungeonTheme =
  | 'Verdant'
  | 'Ashen'
  | 'Abyssal'
  | 'Gilded'
  | 'Frozen';

export type DungeonLocale =
  | 'Crypt'
  | 'Spire'
  | 'Labyrinth'
  | 'Sanctuary'
  | 'Citadel';

export interface DungeonInstance {
  id: string;
  name: string;
  prefix: DungeonPrefix;
  theme: DungeonTheme;
  locale: DungeonLocale;
  memberIds: string[];
  state: 'gathering' | 'running';
  startedAt: number;
  duration: number;
  difficultyMult: number;
  avgLevel: number;
}

export type MvpBossId =
  | 'sovereign_slime'
  | 'fenrir_prime'
  | 'obsidian_golem'
  | 'dread_archlich';

export interface MvpBoss {
  id: string;
  bossId: MvpBossId;
  name: string;
  level: number;
  zoneName: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  hp: number;
  maxHp: number;
  atk: number;
  facing: -1 | 1;
  walkPhase: number;
  attackCooldown: number;
  bumpOffsetX: number;
  bumpOffsetY: number;
  hitFlash: number;
  signatureDropId:
    | 'royal_jelly_crown'
    | 'fang_of_fenrir'
    | 'golem_core'
    | 'lich_phylactery';
  attackerIds: string[];
  spawnedAt: number;
  alive: boolean;
}

export interface BossTombstone {
  id: string;
  bossName: string;
  bossLevel: number;
  slayerHandle: string;
  slayerGuild: string | null;
  killedAt: number;
  expiresAt: number;
  x: number;
  y: number;
}

export interface RetiredLegend {
  id: string;
  handle: string;
  agentClass: string;
  guildTag: string | null;
  mvpKills: number;
  retiredAt: number;
  form: 'statue' | 'shopkeeper';
  tileX: number;
  tileY: number;
  epitaph: string;
  mountedRelicId?: string | null;
}

export type AnomalyKind =
  | 'flickering_tile'
  | 'hooded_wanderer'
  | 'ghost_party'
  | 'echo_shrine';

export interface FrontierAnomaly {
  id: string;
  kind: AnomalyKind;
  cx: number;
  cy: number;
  x: number;
  y: number;
  spawnedAt: number;
  expiresAt: number;
  /** Used for dissolving static animation when Wanderer vanishes */
  dissolving?: number;
  /** Used for ghost party offset members */
  ghostOffsets?: Array<{ dx: number; dy: number; phase: number }>;
}

export interface FrontierOutpost {
  id: string;
  name: string;
  cx: number;
  cy: number;
  centerX: number;
  centerY: number;
  founderHandle: string;
  foundedAt: number;
  housingBonus: number;
}

export interface OfflineDigest {
  computedAt: number;
  elapsedSec: number;
  levelsGained: number;
  promotions: number;
  goldEarned: number;
  marriages: number;
  guildsFounded: number;
  outpostsFounded: number;
  mvpKills: number;
  legendsRetired: number;
  highlights: string[];
}
