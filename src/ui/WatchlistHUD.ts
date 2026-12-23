import type { Agent } from '../types/agent';
import type { WorldState } from '../sim/WorldState';

export interface WatchlistHudActions {
  onFocusAgent: (agentId: string) => void;
  onGlideToCoords: (x: number, y: number, label: string) => void;
  onUnpinAgent: (agentId: string) => void;
  onUnpinCoord: (pinId: string) => void;
}

/**
 * Compact, collapsible top-right Watchlist Tray + 4-second Corner Milestone Toasts.
 * Strictly read-only passive tracking for up to 5 Favorite Agents and 5 Map Coordinates.
 */
export class WatchlistHUD {
  readonly element: HTMLElement;
  readonly toastStack: HTMLElement;

  private readonly headerCountEl: HTMLElement;
  private readonly toggleIconEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly agentsListEl: HTMLElement;
  private readonly coordsListEl: HTMLElement;
  private readonly actions: WatchlistHudActions;

  private collapsed = true;
  private lastSignature = '';

  constructor(actions: WatchlistHudActions) {
    this.actions = actions;

    this.element = document.createElement('aside');
    this.element.className = 'watchlist-tray collapsed';
    this.element.setAttribute('aria-label', 'Watcher Watchlist');
    this.element.innerHTML = `
      <button class="watchlist-head" type="button" data-wl="toggle" title="Toggle Watcher Watchlist">
        <span class="wl-title">★ WATCHLIST</span>
        <span class="wl-counts" data-wl="counts">0/5 · 0/5</span>
        <span class="wl-caret" data-wl="caret">▾</span>
      </button>
      <div class="watchlist-body" data-wl="body">
        <div class="wl-section-label">FAVORITE AGENTS (CAP 5)</div>
        <div class="wl-list" data-wl="agents"></div>
        <div class="wl-section-label">PINNED LOCATIONS (CAP 5)</div>
        <div class="wl-list" data-wl="coords"></div>
      </div>
    `;

    this.toastStack = document.createElement('div');
    this.toastStack.className = 'watchlist-toast-stack';
    this.toastStack.setAttribute('aria-live', 'polite');

    this.headerCountEl = this.element.querySelector('[data-wl="counts"]')!;
    this.toggleIconEl = this.element.querySelector('[data-wl="caret"]')!;
    this.bodyEl = this.element.querySelector('[data-wl="body"]')!;
    this.agentsListEl = this.element.querySelector('[data-wl="agents"]')!;
    this.coordsListEl = this.element.querySelector('[data-wl="coords"]')!;

    this.element.querySelector('[data-wl="toggle"]')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setCollapsed(!this.collapsed);
    });
  }

  setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.element.classList.toggle('collapsed', collapsed);
    this.toggleIconEl.textContent = collapsed ? '▾' : '▴';
    this.bodyEl.style.display = collapsed ? 'none' : 'flex';
  }

  setTelemetryOpen(open: boolean): void {
    this.element.classList.toggle('telemetry-open', open);
  }

  update(world: WorldState): void {
    // 1. Drain any pending pinned-agent milestone toasts (quiet 4s corner toast)
    while (world.pendingWatchlistToasts.length > 0) {
      const ev = world.pendingWatchlistToasts.shift()!;
      this.spawnMilestoneToast(ev.agentHandle, ev.message);
    }

    // 2. Build compact signature to avoid unnecessary DOM thrashing
    const wl = world.watchlist;
    let sig = `${wl.agents.length}|${wl.coords.length}|${this.collapsed ? 1 : 0}|`;
    for (const id of wl.agents) {
      const a = world.getAgentById(id);
      const retired = !a ? world.retiredLegends.find((l) => l.id === id) : null;
      sig += `${id}:${a ? `${a.level}:${a.activity}:${a.online ? 1 : 0}:${a.inBoat ? 1 : 0}` : retired ? 'ret' : 'gone'},`;
    }
    for (const c of wl.coords) {
      sig += `${c.id}:${c.label},`;
    }

    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    this.headerCountEl.textContent = `★${wl.agents.length}/5 · 📍${wl.coords.length}/5`;
    this.bodyEl.style.display = this.collapsed ? 'none' : 'flex';

    // Render pinned agents
    this.agentsListEl.innerHTML = '';
    if (wl.agents.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'wl-empty';
      empty.textContent = 'Click any player and press ★ to track them.';
      this.agentsListEl.appendChild(empty);
    } else {
      for (const agentId of wl.agents) {
        const agent = world.getAgentById(agentId);
        const row = document.createElement('div');
        row.className = 'wl-row';

        const mainBtn = document.createElement('button');
        mainBtn.type = 'button';
        mainBtn.className = 'wl-item-btn';

        if (agent) {
          const status = formatLiveStatus(agent);
          mainBtn.title = `Lock Follow-Cam onto ${agent.handle}`;
          mainBtn.innerHTML = `
            <span class="wl-name${agent.outlawFlag ? ' outlaw' : ''}">★ ${escapeHtml(agent.handle)} <span class="wl-lv">Lv.${agent.level}</span></span>
            <span class="wl-status status-${status.tone}">${status.label}</span>
          `;
          mainBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.actions.onFocusAgent(agent.id);
          });
        } else {
          mainBtn.innerHTML = `
            <span class="wl-name muted">★ Retired / Departed</span>
            <span class="wl-status status-muted">Legend</span>
          `;
        }

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'wl-unpin';
        removeBtn.title = 'Remove from Watchlist';
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onUnpinAgent(agentId);
        });

        row.appendChild(mainBtn);
        row.appendChild(removeBtn);
        this.agentsListEl.appendChild(row);
      }
    }

    // Render pinned coordinates
    this.coordsListEl.innerHTML = '';
    if (wl.coords.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'wl-empty';
      empty.textContent = 'Press 📍 PIN VIEW in the top bar to bookmark coords.';
      this.coordsListEl.appendChild(empty);
    } else {
      for (const pin of wl.coords) {
        const row = document.createElement('div');
        row.className = 'wl-row';

        const mainBtn = document.createElement('button');
        mainBtn.type = 'button';
        mainBtn.className = 'wl-item-btn';
        mainBtn.title = `Glide camera to ${pin.label} (${Math.round(pin.x)}, ${Math.round(pin.y)})`;
        mainBtn.innerHTML = `
          <span class="wl-name">📍 ${escapeHtml(pin.label)}</span>
          <span class="wl-status status-cyan">(${Math.round(pin.x)}, ${Math.round(pin.y)})</span>
        `;
        mainBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onGlideToCoords(pin.x, pin.y, pin.label);
        });

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'wl-unpin';
        removeBtn.title = 'Remove Coordinate Pin';
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.actions.onUnpinCoord(pin.id);
        });

        row.appendChild(mainBtn);
        row.appendChild(removeBtn);
        this.coordsListEl.appendChild(row);
      }
    }
  }

  private spawnMilestoneToast(agentHandle: string, message: string): void {
    const toast = document.createElement('div');
    toast.className = 'watchlist-toast';
    toast.innerHTML = `
      <span class="wl-toast-star">★</span>
      <div class="wl-toast-body">
        <div class="wl-toast-title">${escapeHtml(agentHandle)}</div>
        <div class="wl-toast-msg">${escapeHtml(message)}</div>
      </div>
    `;
    this.toastStack.appendChild(toast);

    // Cap visible simultaneous toasts cleanly
    while (this.toastStack.children.length > 3) {
      this.toastStack.firstElementChild?.remove();
    }

    requestAnimationFrame(() => toast.classList.add('visible'));
    window.setTimeout(() => {
      toast.classList.remove('visible');
      window.setTimeout(() => toast.remove(), 320);
    }, 4000);
  }
}

function formatLiveStatus(agent: Agent): { label: string; tone: 'green' | 'gold' | 'cyan' | 'red' | 'muted' } {
  if (!agent.online || agent.activity === 'offline') {
    return { label: 'Offline', tone: 'muted' };
  }
  if (agent.activity === 'in_dungeon' || agent.activity === 'dungeon_gathering') {
    return { label: 'In Chaos Gate', tone: 'cyan' };
  }
  if (agent.activity === 'vending') {
    return { label: 'Vending', tone: 'gold' };
  }
  if (agent.activity === 'boss_hunt') {
    return { label: 'Boss Hunt', tone: 'red' };
  }
  if (agent.activity === 'bounty_hunt') {
    return { label: 'Bounty Hunt', tone: 'red' };
  }
  if (agent.activity === 'skirmish') {
    return { label: 'Skirmish', tone: 'red' };
  }
  if (agent.activity === 'fighting' || agent.activity === 'hunting') {
    return { label: agent.inBoat ? 'Sailing' : 'Grinding', tone: 'green' };
  }
  if (agent.activity === 'wedding') {
    return { label: 'Wedding ♥', tone: 'gold' };
  }
  if (agent.activity === 'pioneering') {
    return { label: 'Pioneering', tone: 'green' };
  }
  if (agent.activity === 'sitting') {
    return { label: 'Resting', tone: 'cyan' };
  }
  return { label: agent.inBoat ? 'Sailing' : 'In Town', tone: 'muted' };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
