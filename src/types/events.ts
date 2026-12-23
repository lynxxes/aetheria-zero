export interface FloatingNumber {
  id: number;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  age: number;
  duration: number;
  critical?: boolean;
}

export interface LootBeam {
  id: number;
  x: number;
  y: number;
  label: string;
  color: string;
  rarity: 'common' | 'rare' | 'epic';
  age: number;
  duration: number;
}

export interface LightBeamVfx {
  id: number;
  x: number;
  y: number;
  kind: 'login' | 'logout' | 'levelup' | 'wedding';
  age: number;
  duration: number;
}

export interface SpeechBubble {
  id: number;
  agentId: string;
  text: string;
  age: number;
  duration: number;
  rumor?: boolean;
}

export interface EventHighlight {
  x: number;
  y: number;
  label: string;
  color: string;
  age: number;
  duration: number;
}

export type ServerEventCategory =
  | 'system'
  | 'combat'
  | 'level'
  | 'loot'
  | 'forge'
  | 'guild'
  | 'wedding'
  | 'dungeon'
  | 'mvp'
  | 'legacy'
  | 'pioneer'
  | 'relic'
  | 'skirmish'
  | 'bounty'
  | 'social';

export interface ServerEvent {
  id: number;
  timestamp: number;
  text: string;
  tileX: number;
  tileY: number;
  category: ServerEventCategory;
}
