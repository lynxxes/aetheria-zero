import type { ItemId } from './economy';

export interface NamedRelic {
  id: string;
  title: string;
  itemId: ItemId | 'custom_weapon';
  itemName: string;
  plus: number;
  creatorHandle: string;
  currentOwnerId: string | null;
  currentOwnerHandle: string | null;
  mountedLegendId: string | null;
  consignedVendorId: string | null;
  bossesSlain: number;
  totalTrades: number;
  createdAt: number;
  /** Capped at max 5 provenance milestone lines */
  history: string[];
}

export interface OutlawBounty {
  id: string;
  rogueId: string;
  rogueHandle: string;
  offenses: number;
  rewardGold: number;
  lastSeenX: number;
  lastSeenY: number;
  postedAt: number;
}

export interface GuildBanner {
  id: string;
  guildName: string;
  locationName: string;
  tileX: number;
  tileY: number;
  plantedAt: number;
  color: string;
  skirmish?: {
    challengerGuild: string;
    startedAt: number;
    duration: number;
  } | null;
}

export interface WatchlistCoordPin {
  id: string;
  label: string;
  x: number;
  y: number;
}

export interface WatcherWatchlist {
  /** Cap: 5 Favorite Agent IDs */
  agents: string[];
  /** Cap: 5 Map Coordinate Pins */
  coords: WatchlistCoordPin[];
}

export interface WatchlistToastEvent {
  id: number;
  agentHandle: string;
  message: string;
}
