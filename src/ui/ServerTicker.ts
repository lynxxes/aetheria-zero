import type { ServerEvent, ServerEventCategory } from '../types/events';

const CATEGORY_BADGE: Record<ServerEventCategory, { label: string; color: string }> = {
  system: { label: 'SYS', color: '#38d9f5' },
  combat: { label: 'CMB', color: '#ff6b7a' },
  level: { label: 'LV', color: '#fff08a' },
  loot: { label: 'DROP', color: '#f5c242' },
  forge: { label: 'FORGE', color: '#e87a35' },
  guild: { label: 'GUILD', color: '#9869ff' },
  wedding: { label: 'WED', color: '#ffb8de' },
  dungeon: { label: 'GATE', color: '#38d9f5' },
  mvp: { label: 'MVP', color: '#ff6b7a' },
  legacy: { label: 'LEGEND', color: '#fff08a' },
  pioneer: { label: 'POST', color: '#7cc968' },
  social: { label: 'TOWN', color: '#7cc968' },
  relic: { label: 'RELIC', color: '#f5c242' },
  skirmish: { label: 'GUILD', color: '#ff6b7a' },
  bounty: { label: 'BOUNTY', color: '#ff3b30' },
};

/**
 * Clickable bottom Server Ticker backed by the rolling 30-event buffer.
 * Clicking any entry glides the camera smoothly to its (x, y) coordinates
 * and highlights the event on-screen for 3 seconds.
 */
export class ServerTicker {
  readonly element: HTMLElement;
  private readonly stripEl: HTMLDivElement;
  private readonly drawerEl: HTMLDivElement;
  private readonly listEl: HTMLUListElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly onSelect: (event: ServerEvent, color: string) => void;

  private lastSignature = '';
  private expanded = false;

  constructor(onSelect: (event: ServerEvent, color: string) => void) {
    this.onSelect = onSelect;

    this.element = document.createElement('section');
    this.element.className = 'server-ticker-wrap';
    this.element.setAttribute('aria-label', 'Server Event Ticker');
    this.element.innerHTML = `
      <div class="ticker-drawer" data-ticker="drawer">
        <div class="ticker-drawer-head">
          <span>SERVER EVENT FEED (LAST 30) · CLICK ANY ENTRY TO GLIDE</span>
          <button class="ticker-close" type="button" data-ticker="close">×</button>
        </div>
        <ul class="ticker-drawer-list" data-ticker="list"></ul>
      </div>
      <div class="server-ticker-bar">
        <button class="ticker-toggle" type="button" data-ticker="toggle" title="Expand rolling 30-event feed">
          TICKER <span data-ticker="count">0</span> ▴
        </button>
        <div class="ticker-strip" data-ticker="strip"></div>
      </div>
    `;

    this.stripEl = this.element.querySelector('[data-ticker="strip"]')!;
    this.drawerEl = this.element.querySelector('[data-ticker="drawer"]')!;
    this.listEl = this.element.querySelector('[data-ticker="list"]')!;
    this.toggleBtn = this.element.querySelector('[data-ticker="toggle"]')!;

    this.toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setExpanded(!this.expanded);
    });
    this.element.querySelector('[data-ticker="close"]')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setExpanded(false);
    });
  }

  private setExpanded(open: boolean): void {
    this.expanded = open;
    this.drawerEl.classList.toggle('open', open);
  }

  update(events: readonly ServerEvent[]): void {
    const headId = events[0]?.id ?? 0;
    const sig = `${events.length}|${headId}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const countEl = this.toggleBtn.querySelector('[data-ticker="count"]');
    if (countEl) countEl.textContent = String(events.length);

    // Render top 5 recent clickable items in the bottom ticker strip
    this.stripEl.innerHTML = '';
    const stripItems = events.slice(0, 6);
    for (const ev of stripItems) {
      const meta = CATEGORY_BADGE[ev.category] ?? CATEGORY_BADGE.system;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ticker-item';
      btn.title = `Glide camera to (${Math.round(ev.tileX)}, ${Math.round(ev.tileY)})`;
      btn.innerHTML = `<span class="ticker-badge" style="color:${meta.color};border-color:${meta.color}">${meta.label}</span><span class="ticker-text"></span>`;
      btn.querySelector('.ticker-text')!.textContent = ev.text;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelect(ev, meta.color);
      });
      this.stripEl.appendChild(btn);
    }

    // Render full 30-event scrollable drawer list
    this.listEl.innerHTML = '';
    for (const ev of events) {
      const meta = CATEGORY_BADGE[ev.category] ?? CATEGORY_BADGE.system;
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ticker-drawer-row';
      const mins = Math.floor(ev.timestamp / 60);
      const secs = Math.floor(ev.timestamp % 60);
      const stamp = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      btn.innerHTML = `
        <span class="ticker-time">[${stamp}]</span>
        <span class="ticker-badge" style="color:${meta.color};border-color:${meta.color}">${meta.label}</span>
        <span class="ticker-row-text"></span>
        <span class="ticker-coords">(${Math.round(ev.tileX)}, ${Math.round(ev.tileY)})</span>
      `;
      btn.querySelector('.ticker-row-text')!.textContent = ev.text;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelect(ev, meta.color);
      });
      li.appendChild(btn);
      this.listEl.appendChild(li);
    }
  }
}
