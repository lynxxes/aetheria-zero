import type { TrackSpec } from '../audio/TrackCatalog';
import { formatTimeOfDay } from '../render/AtmosphereRenderer';
import type { Camera } from '../render/Camera';
import type { SpriteAtlas } from '../render/SpriteAtlas';
import type { WorldState } from '../sim/WorldState';
import { MASTER_ITEMS } from '../types/economy';
import type { OfflineDigest } from '../types/endgame';
import type { ServerEvent } from '../types/events';
import { ChronicleDrawer } from './ChronicleDrawer';
import { ServerTicker } from './ServerTicker';
import { TelemetryCard } from './TelemetryCard';
import { WatchlistHUD } from './WatchlistHUD';

export interface WatcherHudActions {
  onCenterPlaza: () => void;
  onFollowRandom: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onClearFollow: () => void;
  onSelectTickerEvent: (event: ServerEvent, color: string) => void;
  onToggleAudio: () => boolean;
  onToggleClockSync: () => boolean;
  onPinCurrentView: () => void;
  onToggleStarAgent: (agentId: string) => void;
  onUnpinCoord: (pinId: string) => void;
  onFocusAgent: (agentId: string) => void;
  onGlideToCoords: (x: number, y: number, label: string) => void;
  onChronicleVisibility: (open: boolean) => void;
  onDigestVisibility: (open: boolean) => void;
}

/**
 * Unobtrusive dark-pixel Observer Console HUD (Expansion 1.1).
 * Strictly zero-play: passive telemetry, Day/Night local-clock toggle,
 * Watchlist bookmarks (★ Agents & 📍 Map Coords), read-only Market Ledger,
 * Server Chronicle Drawer, clickable Server Ticker, and Audio Toggle.
 */
export class WatcherHUD {
  private readonly telemetry: TelemetryCard;
  private readonly ticker: ServerTicker;
  readonly chronicle: ChronicleDrawer;
  readonly watchlist: WatchlistHUD;
  private readonly onlineEl: HTMLElement;
  private readonly zoomEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly stallsEl: HTMLElement;
  private readonly clockBtn: HTMLButtonElement;
  private readonly pinViewBtn: HTMLButtonElement;
  private readonly marketPanel: HTMLElement;
  private readonly marketBody: HTMLElement;
  private readonly marketSummary: HTMLElement;
  private readonly marketBtn: HTMLButtonElement;
  private readonly chronicleBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly nowPlayingToast: HTMLElement;
  private readonly nowPlayingTitle: HTMLElement;
  private readonly nowPlayingMeta: HTMLElement;

  private marketOpen = false;
  private lastHudTick = 0;
  private toastTimeout: number | null = null;
  private currentTrack: TrackSpec | null = null;

  constructor(root: HTMLElement, atlas: SpriteAtlas, actions: WatcherHudActions) {
    const topBar = document.createElement('header');
    topBar.className = 'watcher-topbar';
    topBar.innerHTML = `
      <div class="hud-pill">
        <span class="live-dot"></span>
        <span class="brand-title">AETHERIA: ZERO</span>
        <span class="hud-divider"></span>
        <span class="hud-stat">ONLINE <strong data-hud="online">0/0</strong></span>
        <span class="hud-divider hide-mobile"></span>
        <span class="hud-stat hide-mobile">STALLS <strong data-hud="stalls">0</strong></span>
        <span class="hud-divider hide-mobile"></span>
        <span class="hud-stat hide-mobile">VIEW <strong data-hud="zoom">2.5x</strong></span>
        <span class="hud-divider hide-mobile"></span>
        <span class="hud-stat hide-mobile"><strong data-hud="fps">60</strong> FPS</span>
        <span class="hud-divider"></span>
        <button class="clock-btn" type="button" data-action="clock" title="Click to toggle 24-min Sim Day/Night vs Real-World Local Clock">☀ 08:24 SIM</button>
      </div>
      <div class="hud-controls">
        <button class="hud-btn" type="button" data-action="pin-view" title="Pin current map coordinates to Watchlist (Cap 5)">📍 PIN</button>
        <button class="hud-btn" type="button" data-action="audio" title="Toggle 30-Track Procedural JRPG Soundtrack">♪ AUDIO: OFF</button>
        <button class="hud-btn" type="button" data-action="chronicle" title="Open Server Chronicle (Guilds, Merchants, Legends, Relics, Offline Digest)">CHRONICLE</button>
        <button class="hud-btn" type="button" data-action="market" title="Inspect live Regional Market Ledger (read-only)">MARKET</button>
        <button class="hud-btn" type="button" data-action="plaza" title="Glide camera to Root Town Plaza">PLAZA</button>
        <button class="hud-btn" type="button" data-action="random" title="Lock camera onto a random active player">FOLLOW</button>
        <button class="hud-btn" type="button" data-action="zoom-out" title="Zoom Out">−</button>
        <button class="hud-btn" type="button" data-action="zoom-in" title="Zoom In">+</button>
      </div>
    `;

    this.marketPanel = document.createElement('aside');
    this.marketPanel.className = 'market-panel';
    this.marketPanel.setAttribute('aria-label', 'Regional Market Ledger');
    this.marketPanel.innerHTML = `
      <div class="market-head">
        <span>REGIONAL MARKET LEDGER</span>
        <button class="telemetry-close" type="button" data-market="close">×</button>
      </div>
      <div class="market-summary" data-market="summary">—</div>
      <table class="market-table">
        <thead>
          <tr><th>ITEM</th><th>STK</th><th>BASE</th><th>LIVE</th></tr>
        </thead>
        <tbody data-market="tbody"></tbody>
      </table>
    `;

    this.nowPlayingToast = document.createElement('div');
    this.nowPlayingToast.className = 'now-playing-toast';
    this.nowPlayingToast.setAttribute('role', 'status');
    this.nowPlayingToast.innerHTML = `
      <span class="np-icon">♪</span>
      <div class="np-text">
        <div class="np-title" data-np="title">Now Playing: Aetheria Prelude</div>
        <div class="np-meta" data-np="meta">96 BPM · Major</div>
      </div>
    `;

    this.telemetry = new TelemetryCard(atlas, actions.onClearFollow, actions.onToggleStarAgent);
    this.watchlist = new WatchlistHUD({
      onFocusAgent: actions.onFocusAgent,
      onGlideToCoords: actions.onGlideToCoords,
      onUnpinAgent: actions.onToggleStarAgent,
      onUnpinCoord: actions.onUnpinCoord,
    });
    this.ticker = new ServerTicker(actions.onSelectTickerEvent);
    this.chronicle = new ChronicleDrawer({
      onFocusAgent: actions.onFocusAgent,
      onGlideToCoords: actions.onGlideToCoords,
      onVisibilityChange: (open) => {
        this.chronicleBtn.classList.toggle('active', open);
        actions.onChronicleVisibility(open);
      },
    });
    this.chronicle.setOnDigestVisibility(actions.onDigestVisibility);

    root.appendChild(topBar);
    root.appendChild(this.marketPanel);
    root.appendChild(this.watchlist.element);
    root.appendChild(this.telemetry.element);
    root.appendChild(this.watchlist.toastStack);
    root.appendChild(this.nowPlayingToast);
    root.appendChild(this.ticker.element);
    root.appendChild(this.chronicle.element);
    root.appendChild(this.chronicle.digestOverlay);

    this.onlineEl = topBar.querySelector('[data-hud="online"]')!;
    this.stallsEl = topBar.querySelector('[data-hud="stalls"]')!;
    this.zoomEl = topBar.querySelector('[data-hud="zoom"]')!;
    this.fpsEl = topBar.querySelector('[data-hud="fps"]')!;
    this.clockBtn = topBar.querySelector('[data-action="clock"]')!;
    this.pinViewBtn = topBar.querySelector('[data-action="pin-view"]')!;
    this.marketBtn = topBar.querySelector('[data-action="market"]')!;
    this.chronicleBtn = topBar.querySelector('[data-action="chronicle"]')!;
    this.audioBtn = topBar.querySelector('[data-action="audio"]')!;
    this.marketBody = this.marketPanel.querySelector('[data-market="tbody"]')!;
    this.marketSummary = this.marketPanel.querySelector('[data-market="summary"]')!;
    this.nowPlayingTitle = this.nowPlayingToast.querySelector('[data-np="title"]')!;
    this.nowPlayingMeta = this.nowPlayingToast.querySelector('[data-np="meta"]')!;

    topBar.querySelector('[data-action="plaza"]')!.addEventListener('click', actions.onCenterPlaza);
    topBar.querySelector('[data-action="random"]')!.addEventListener('click', actions.onFollowRandom);
    topBar.querySelector('[data-action="zoom-in"]')!.addEventListener('click', actions.onZoomIn);
    topBar.querySelector('[data-action="zoom-out"]')!.addEventListener('click', actions.onZoomOut);
    this.marketBtn.addEventListener('click', () => this.toggleMarket());
    this.marketPanel.querySelector('[data-market="close"]')!.addEventListener('click', () => this.toggleMarket(false));

    this.clockBtn.addEventListener('click', () => {
      const synced = actions.onToggleClockSync();
      this.clockBtn.classList.toggle('synced', synced);
    });

    this.pinViewBtn.addEventListener('click', () => {
      actions.onPinCurrentView();
      this.watchlist.setCollapsed(false);
    });

    this.audioBtn.addEventListener('click', () => {
      const enabled = actions.onToggleAudio();
      this.audioBtn.textContent = enabled ? '♪ AUDIO: ON' : '♪ AUDIO: OFF';
      this.audioBtn.classList.toggle('active', enabled);
      if (!enabled) {
        this.nowPlayingToast.classList.remove('visible');
      }
    });
  }

  bindChronicleButton(getWorld: () => WorldState): void {
    this.chronicleBtn.addEventListener('click', () => {
      const next = !this.chronicle.isOpen();
      this.chronicle.setOpen(next, getWorld(), this.currentTrack ?? undefined);
    });
  }

  showNowPlaying(track: TrackSpec): void {
    this.currentTrack = track;
    this.nowPlayingTitle.textContent = `Now Playing: ${track.title}`;
    this.nowPlayingMeta.textContent = `#${track.id}/30 · ${track.bpm} BPM · ${track.mode.replaceAll('_', ' ')}`;
    this.nowPlayingToast.classList.add('visible');

    if (this.toastTimeout !== null) {
      window.clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = window.setTimeout(() => {
      this.nowPlayingToast.classList.remove('visible');
    }, 5200);
  }

  showOfflineDigest(digest: OfflineDigest): void {
    this.chronicle.showOfflineDigest(digest);
  }

  private toggleMarket(force?: boolean): void {
    this.marketOpen = force !== undefined ? force : !this.marketOpen;
    this.marketPanel.classList.toggle('open', this.marketOpen);
    this.marketBtn.classList.toggle('active', this.marketOpen);
  }

  update(world: WorldState, camera: Camera, fps: number, elapsedSec: number): void {
    const selected = world.getAgentById(world.selectedAgentId);
    const tombstone = world.selectedTombstoneId
      ? world.tombstones.find((t) => t.id === world.selectedTombstoneId) ?? null
      : null;
    const anomaly = world.selectedAnomalyId
      ? world.anomalies.find((a) => a.id === world.selectedAnomalyId) ?? null
      : null;
    const legend = world.selectedLegendId
      ? world.retiredLegends.find((l) => l.id === world.selectedLegendId) ?? null
      : null;

    this.telemetry.update(world, selected, tombstone, anomaly, legend);
    this.watchlist.setTelemetryOpen(this.telemetry.isOpen());
    this.watchlist.update(world);
    this.ticker.update(world.serverEvents);

    if (elapsedSec - this.lastHudTick < 0.25) return;
    this.lastHudTick = elapsedSec;

    this.onlineEl.textContent = `${world.getOnlineAgentCount()}/${world.agents.length}`;
    this.stallsEl.textContent = String(world.vendingStalls.size);
    const lodLabel = camera.getLodMode().toUpperCase();
    this.zoomEl.textContent = `${camera.zoom.toFixed(1)}x (${lodLabel})`;
    this.fpsEl.textContent = String(fps);

    const tod = formatTimeOfDay(world.timeOfDay);
    this.clockBtn.textContent = `${tod.icon} ${tod.hhmm} ${world.syncLocalClock ? 'LOCAL' : 'SIM'}`;
    this.clockBtn.classList.toggle('synced', world.syncLocalClock);
    this.pinViewBtn.disabled = world.watchlist.coords.length >= 5;
    this.pinViewBtn.title =
      world.watchlist.coords.length >= 5
        ? 'Map coordinate pins full (5/5)'
        : 'Pin current map coordinates to Watchlist (Cap 5)';

    if (this.marketOpen) {
      this.renderMarketTable(world);
    }
    if (this.chronicle.isOpen()) {
      this.chronicle.render(world, this.currentTrack);
    }
  }

  private renderMarketTable(world: WorldState): void {
    this.marketSummary.textContent = `STALLS: ${world.vendingStalls.size} · GUILDS: ${world.guilds.size} · OUTPOSTS: ${world.outposts.length} · SUNK: ${world.totalGoldSunk.toLocaleString()}g`;

    const entries = world.market.getAllEntries();
    let html = '';
    for (const e of entries) {
      const def = MASTER_ITEMS[e.itemId];
      const pct = Math.round(((e.currentPrice - e.basePrice) / e.basePrice) * 100);
      const cls = pct > 0 ? 'price-up' : pct < 0 ? 'price-down' : 'price-flat';
      const arrow = pct > 0 ? `▲+${pct}%` : pct < 0 ? `▼${pct}%` : '—';
      html += `<tr>
        <td>${def.name}</td>
        <td>${e.currentStock}</td>
        <td class="muted">${e.basePrice}g</td>
        <td class="${cls}"><strong>${e.currentPrice}g</strong> <span class="drift">${arrow}</span></td>
      </tr>`;
    }
    this.marketBody.innerHTML = html;
  }
}
