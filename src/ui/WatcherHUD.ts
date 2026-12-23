import type { TrackSpec } from '../audio/TrackCatalog';
import type { Camera } from '../render/Camera';
import type { SpriteAtlas } from '../render/SpriteAtlas';
import type { WorldState } from '../sim/WorldState';
import { MASTER_ITEMS } from '../types/economy';
import type { OfflineDigest } from '../types/endgame';
import type { ServerEvent } from '../types/events';
import { ChronicleDrawer } from './ChronicleDrawer';
import { ServerTicker } from './ServerTicker';
import { TelemetryCard } from './TelemetryCard';

export interface WatcherHudActions {
  onCenterPlaza: () => void;
  onFollowRandom: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onClearFollow: () => void;
  onSelectTickerEvent: (event: ServerEvent, color: string) => void;
  onToggleAudio: () => boolean;
  onFocusAgent: (agentId: string) => void;
  onGlideToCoords: (x: number, y: number, label: string) => void;
  onChronicleVisibility: (open: boolean) => void;
  onDigestVisibility: (open: boolean) => void;
}

/**
 * Unobtrusive dark-pixel Observer Console HUD (Phase 4 Final).
 * Strictly zero-play: passive telemetry, read-only Market Ledger,
 * Server Chronicle Drawer, clickable Server Ticker, Audio Toggle (muted by default),
 * and subtle ♪ Now Playing soundtrack toast.
 */
export class WatcherHUD {
  private readonly telemetry: TelemetryCard;
  private readonly ticker: ServerTicker;
  readonly chronicle: ChronicleDrawer;
  private readonly onlineEl: HTMLElement;
  private readonly zoomEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly stallsEl: HTMLElement;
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
      </div>
      <div class="hud-controls">
        <button class="hud-btn" type="button" data-action="audio" title="Toggle 30-Track Procedural JRPG Soundtrack">♪ AUDIO: OFF</button>
        <button class="hud-btn" type="button" data-action="chronicle" title="Open Server Chronicle (Top Guilds, Merchants, Legends, Offline Digest)">CHRONICLE</button>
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

    this.telemetry = new TelemetryCard(atlas, actions.onClearFollow);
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
    root.appendChild(this.telemetry.element);
    root.appendChild(this.nowPlayingToast);
    root.appendChild(this.ticker.element);
    root.appendChild(this.chronicle.element);
    root.appendChild(this.chronicle.digestOverlay);

    this.onlineEl = topBar.querySelector('[data-hud="online"]')!;
    this.stallsEl = topBar.querySelector('[data-hud="stalls"]')!;
    this.zoomEl = topBar.querySelector('[data-hud="zoom"]')!;
    this.fpsEl = topBar.querySelector('[data-hud="fps"]')!;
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

    this.telemetry.update(selected, tombstone, anomaly, world.simTime);
    this.ticker.update(world.serverEvents);

    if (elapsedSec - this.lastHudTick < 0.25) return;
    this.lastHudTick = elapsedSec;

    this.onlineEl.textContent = `${world.getOnlineAgentCount()}/${world.agents.length}`;
    this.stallsEl.textContent = String(world.vendingStalls.size);
    const lodLabel = camera.getLodMode().toUpperCase();
    this.zoomEl.textContent = `${camera.zoom.toFixed(1)}x (${lodLabel})`;
    this.fpsEl.textContent = String(fps);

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
