import type { TrackSpec } from '../audio/TrackCatalog';
import { formatElapsedDuration } from '../persistence/OfflineSim';
import type { WorldState } from '../sim/WorldState';
import type { OfflineDigest } from '../types/endgame';

type ChronicleTab = 'guilds' | 'merchants' | 'legends' | 'relics' | 'offline';

export interface ChronicleActions {
  onFocusAgent: (agentId: string) => void;
  onGlideToCoords: (x: number, y: number, label: string) => void;
  onVisibilityChange: (open: boolean) => void;
}

/**
 * Toggleable Server Chronicle Drawer + "While You Were Offline" Digest Modal.
 * Read-only Watcher archival console displaying Top Guilds, Richest Merchants,
 * Retired Legends, Named Relics, and Offline Catch-Up summaries.
 */
export class ChronicleDrawer {
  readonly element: HTMLElement;
  readonly digestOverlay: HTMLElement;

  private readonly bodyEl: HTMLElement;
  private readonly tabBtns: HTMLButtonElement[];
  private readonly actions: ChronicleActions;
  private activeTab: ChronicleTab = 'guilds';
  private open = false;
  private digestOpen = false;
  private onDigestVisibility?: (open: boolean) => void;

  constructor(actions: ChronicleActions) {
    this.actions = actions;

    // 1. Server Chronicle Drawer Modal
    this.element = document.createElement('div');
    this.element.className = 'chronicle-backdrop';
    this.element.innerHTML = `
      <section class="chronicle-modal" role="dialog" aria-label="Server Chronicle">
        <header class="chronicle-head">
          <div>
            <div class="chronicle-title">SERVER CHRONICLE · AETHERIA: ZERO</div>
            <div class="chronicle-sub">Read-Only Shard Archive · Persistent Autonomous History</div>
          </div>
          <button class="telemetry-close" type="button" data-chron="close">×</button>
        </header>
        <nav class="chronicle-tabs">
          <button class="chron-tab active" type="button" data-tab="guilds">TOP GUILDS</button>
          <button class="chron-tab" type="button" data-tab="merchants">RICHEST MERCHANTS</button>
          <button class="chron-tab" type="button" data-tab="legends">RETIRED LEGENDS</button>
          <button class="chron-tab" type="button" data-tab="relics">RELICS</button>
          <button class="chron-tab" type="button" data-tab="offline">OFFLINE DIGEST</button>
        </nav>
        <div class="chronicle-body" data-chron="body"></div>
      </section>
    `;

    this.bodyEl = this.element.querySelector('[data-chron="body"]')!;
    this.tabBtns = Array.from(this.element.querySelectorAll('.chron-tab'));

    for (const btn of this.tabBtns) {
      btn.addEventListener('click', () => {
        this.activeTab = (btn.dataset.tab as ChronicleTab) || 'guilds';
        for (const b of this.tabBtns) {
          b.classList.toggle('active', b === btn);
        }
        if (this.lastWorld) this.render(this.lastWorld, this.lastTrack);
      });
    }

    this.element.querySelector('[data-chron="close"]')!.addEventListener('click', () => this.setOpen(false));
    this.element.addEventListener('click', (e) => {
      if (e.target === this.element) this.setOpen(false);
    });

    // 2. "While You Were Offline" Digest Modal
    this.digestOverlay = document.createElement('div');
    this.digestOverlay.className = 'digest-backdrop';
    this.digestOverlay.innerHTML = `
      <section class="digest-modal" role="dialog" aria-label="While You Were Offline">
        <header class="chronicle-head">
          <div>
            <div class="chronicle-title">WHILE YOU WERE OFFLINE</div>
            <div class="chronicle-sub" data-digest="elapsed">Shard continued running autonomously</div>
          </div>
          <button class="telemetry-close" type="button" data-digest="close">×</button>
        </header>
        <div class="digest-body" data-digest="body"></div>
        <footer class="digest-footer">
          <button class="hud-btn active" type="button" data-digest="dismiss">RESUME OBSERVATION</button>
        </footer>
      </section>
    `;

    const dismiss = () => this.closeOfflineDigest();
    this.digestOverlay.querySelector('[data-digest="close"]')!.addEventListener('click', dismiss);
    this.digestOverlay.querySelector('[data-digest="dismiss"]')!.addEventListener('click', dismiss);
    this.digestOverlay.addEventListener('click', (e) => {
      if (e.target === this.digestOverlay) dismiss();
    });
  }

  private lastWorld: WorldState | null = null;
  private lastTrack: TrackSpec | null = null;

  setOnDigestVisibility(cb: (open: boolean) => void): void {
    this.onDigestVisibility = cb;
  }

  isOpen(): boolean {
    return this.open;
  }

  isDigestOpen(): boolean {
    return this.digestOpen;
  }

  setOpen(open: boolean, world?: WorldState, track?: TrackSpec): void {
    this.open = open;
    this.element.classList.toggle('open', open);
    this.actions.onVisibilityChange(open);
    if (open && world) {
      this.render(world, track ?? this.lastTrack);
    }
  }

  showOfflineDigest(digest: OfflineDigest): void {
    this.digestOpen = true;
    this.digestOverlay.classList.add('open');
    this.onDigestVisibility?.(true);

    const ticks = Math.max(1, Math.floor(digest.elapsedSec / 600));
    const elapsedEl = this.digestOverlay.querySelector('[data-digest="elapsed"]')!;
    elapsedEl.textContent = `Elapsed Time: ${formatElapsedDuration(digest.elapsedSec)} (${ticks} macro-ticks) · Deterministic Catch-Up Complete`;

    const body = this.digestOverlay.querySelector('[data-digest="body"]')!;
    body.innerHTML = `
      <div class="digest-stats">
        <div class="digest-stat"><span>ELAPSED TIME</span><strong>${formatElapsedDuration(digest.elapsedSec)}</strong></div>
        <div class="digest-stat"><span>LEVELS GAINED</span><strong>+${digest.levelsGained}</strong></div>
        <div class="digest-stat"><span>BOSSES SLAIN</span><strong>${digest.mvpKills}</strong></div>
        <div class="digest-stat"><span>WEDDINGS / GUILDS</span><strong>${digest.marriages} / ${digest.guildsFounded}</strong></div>
        <div class="digest-stat"><span>NEW OUTPOSTS</span><strong>${digest.outpostsFounded}</strong></div>
        <div class="digest-stat"><span>RETIRED LEGENDS</span><strong>${digest.legendsRetired}</strong></div>
      </div>
      <div class="digest-highlights">
        <div class="telemetry-label">5-LINE SHARD REPORT (GOLD CIRCULATED: ${digest.goldEarned.toLocaleString()}g)</div>
        <ul>${digest.highlights.slice(0, 5).map((h) => `<li>◆ ${escapeHtml(h)}</li>`).join('')}</ul>
      </div>
    `;
  }

  closeOfflineDigest(): void {
    if (!this.digestOpen) return;
    this.digestOpen = false;
    this.digestOverlay.classList.remove('open');
    this.onDigestVisibility?.(false);
  }

  render(world: WorldState, currentTrack: TrackSpec | null): void {
    this.lastWorld = world;
    this.lastTrack = currentTrack;
    if (!this.open) return;

    if (this.activeTab === 'guilds') {
      this.renderGuildsTab(world);
    } else if (this.activeTab === 'merchants') {
      this.renderMerchantsTab(world);
    } else if (this.activeTab === 'legends') {
      this.renderLegendsTab(world);
    } else if (this.activeTab === 'relics') {
      this.renderRelicsTab(world);
    } else {
      this.renderOfflineTab(world, currentTrack);
    }
  }

  private renderGuildsTab(world: WorldState): void {
    const agg = new Map<string, { name: string; members: number; totalLevel: number; totalGold: number }>();
    for (const g of world.guilds.values()) {
      agg.set(g.name, { name: g.name, members: 0, totalLevel: 0, totalGold: 0 });
    }
    for (const a of world.agents) {
      if (!a.guildTag) continue;
      let row = agg.get(a.guildTag);
      if (!row) {
        row = { name: a.guildTag, members: 0, totalLevel: 0, totalGold: 0 };
        agg.set(a.guildTag, row);
      }
      row.members++;
      row.totalLevel += a.level;
      row.totalGold += a.gold;
    }

    const sorted = Array.from(agg.values())
      .filter((r) => r.members > 0)
      .sort((a, b) => b.totalLevel - a.totalLevel);

    if (sorted.length === 0) {
      this.bodyEl.innerHTML = `<div class="chron-empty">No guilds chartered yet.</div>`;
      return;
    }

    const rows = sorted
      .map(
        (g, idx) => `
      <tr>
        <td class="muted">#${idx + 1}</td>
        <td class="violet"><strong>&lt;${escapeHtml(g.name)}&gt;</strong></td>
        <td>${g.members}</td>
        <td>Lv.${Math.round(g.totalLevel / g.members)} avg</td>
        <td class="gold">${g.totalGold.toLocaleString()}g</td>
      </tr>`,
      )
      .join('');

    const bannersHtml =
      world.guildBanners.length === 0
        ? ''
        : `<div class="offline-card">
            <div class="offline-card-head">
              <span>CLAIMED TERRITORY BANNERS (+10% LOCAL LOOT)</span>
              <span class="cyan">${world.guildBanners.length} ACTIVE</span>
            </div>
            <ul>${world.guildBanners
              .map(
                (b) =>
                  `<li>⚑ <strong class="violet">&lt;${escapeHtml(b.guildName)}&gt;</strong> holds <strong>${escapeHtml(b.locationName)}</strong> (${b.tileX}, ${b.tileY})${b.skirmish ? ` · <span class="outlaw">SKIRMISH vs &lt;${escapeHtml(b.skirmish.challengerGuild)}&gt;</span>` : ''}</li>`,
              )
              .join('')}</ul>
          </div>`;

    this.bodyEl.innerHTML = `
      <table class="chron-table">
        <thead><tr><th>RANK</th><th>GUILD</th><th>MEMBERS</th><th>POWER</th><th>TREASURY</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${bannersHtml}
    `;
  }

  private renderMerchantsTab(world: WorldState): void {
    const sorted = [...world.agents]
      .sort((a, b) => b.gold - a.gold)
      .slice(0, 12);

    const table = document.createElement('table');
    table.className = 'chron-table';
    table.innerHTML = `
      <thead><tr><th>#</th><th>HANDLE</th><th>CLASS</th><th>GEAR</th><th>GOLD</th></tr></thead>
      <tbody></tbody>
    `;
    const tbody = table.querySelector('tbody')!;

    sorted.forEach((a, idx) => {
      const tr = document.createElement('tr');
      tr.className = 'chron-clickable';
      tr.title = `Lock Follow-Cam onto ${a.handle}`;
      const relic = world.getRelicById(a.namedRelicId);
      const gearLabel = relic
        ? relic.title
        : a.gear.plus > 0
          ? `+${a.gear.plus} ${a.gear.weapon}`
          : a.gear.weapon;
      tr.innerHTML = `
        <td class="muted">#${idx + 1}</td>
        <td><strong>${escapeHtml(a.handle)}</strong>${a.guildTag ? ` <span class="violet">&lt;${escapeHtml(a.guildTag)}&gt;</span>` : ''}</td>
        <td>Lv.${a.level} ${a.agentClass}</td>
        <td class="${relic ? 'gold' : 'muted'}">${escapeHtml(gearLabel)}</td>
        <td class="gold"><strong>${a.gold.toLocaleString()}g</strong></td>
      `;
      tr.addEventListener('click', () => {
        this.setOpen(false);
        this.actions.onFocusAgent(a.id);
      });
      tbody.appendChild(tr);
    });

    this.bodyEl.innerHTML = '';
    this.bodyEl.appendChild(table);
  }

  private renderLegendsTab(world: WorldState): void {
    if (world.retiredLegends.length === 0) {
      this.bodyEl.innerHTML = `
        <div class="chron-empty">
          No Level 99 veterans have retired yet.<br/>
          When an agent hits Lv.99 and defeats an MVP Field Boss, they may retire into a permanent golden Memorial Statue in Root Town.
        </div>
      `;
      return;
    }

    const list = document.createElement('div');
    list.className = 'legend-cards';
    for (const leg of world.retiredLegends) {
      const mountedRelic = world.getRelicById(leg.mountedRelicId);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'legend-card';
      card.innerHTML = `
        <div class="legend-name">★ ${escapeHtml(leg.handle)} ${leg.guildTag ? `<span class="violet">&lt;${escapeHtml(leg.guildTag)}&gt;</span>` : ''}</div>
        <div class="legend-meta">${escapeHtml(leg.epitaph)} · Form: ${leg.form.toUpperCase()}</div>
        ${mountedRelic ? `<div class="legend-relic">◆ Enshrined Relic: ${escapeHtml(mountedRelic.title)}</div>` : ''}
        <div class="legend-coords">Click to glide to Root Town Memorial (${leg.tileX}, ${leg.tileY})</div>
      `;
      card.addEventListener('click', () => {
        this.setOpen(false);
        this.actions.onGlideToCoords(leg.tileX + 0.5, leg.tileY + 0.5, `Memorial: ${leg.handle}`);
      });
      list.appendChild(card);
    }

    this.bodyEl.innerHTML = '';
    this.bodyEl.appendChild(list);
  }

  private renderRelicsTab(world: WorldState): void {
    if (world.relics.length === 0) {
      this.bodyEl.innerHTML = `
        <div class="chron-empty">
          No Named Relics forged or dropped yet.<br/>
          Any weapon/armor forged to <strong>+7</strong> or any <strong>MVP Field Boss signature drop</strong> births a persistent Named Artifact with full generational lineage.
        </div>
      `;
      return;
    }

    const list = document.createElement('div');
    list.className = 'legend-cards';

    for (const r of world.relics) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'legend-card relic-card';

      let holderLabel = 'Unclaimed';
      if (r.mountedLegendId) {
        const leg = world.retiredLegends.find((l) => l.id === r.mountedLegendId);
        holderLabel = leg ? `Enshrined on ${leg.handle}'s Memorial Statue` : 'Enshrined in Root Town';
      } else if (r.consignedVendorId) {
        const ven = world.getAgentById(r.consignedVendorId);
        holderLabel = ven ? `Consigned at ${ven.handle}'s Vending Stall` : 'Consigned to Vending Lane';
      } else if (r.currentOwnerHandle) {
        holderLabel = `Wielded by ${r.currentOwnerHandle}`;
      }

      const historyItems = r.history
        .slice(0, 5)
        .map((line) => `<li>◆ ${escapeHtml(line)}</li>`)
        .join('');

      card.innerHTML = `
        <div class="legend-name">◆ ${escapeHtml(r.title)} <span class="muted">(${r.plus > 0 ? `+${r.plus} ` : ''}${escapeHtml(r.itemName)})</span></div>
        <div class="legend-meta">Creator: <strong>${escapeHtml(r.creatorHandle)}</strong> · ${escapeHtml(holderLabel)} · MVPs Slain: ${r.bossesSlain} · Trades: ${r.totalTrades}</div>
        <ul class="relic-history-list">${historyItems}</ul>
      `;

      card.addEventListener('click', () => {
        if (r.currentOwnerId && world.getAgentById(r.currentOwnerId)) {
          this.setOpen(false);
          this.actions.onFocusAgent(r.currentOwnerId);
        } else if (r.consignedVendorId && world.getAgentById(r.consignedVendorId)) {
          this.setOpen(false);
          this.actions.onFocusAgent(r.consignedVendorId);
        } else if (r.mountedLegendId) {
          const leg = world.retiredLegends.find((l) => l.id === r.mountedLegendId);
          if (leg) {
            this.setOpen(false);
            this.actions.onGlideToCoords(leg.tileX + 0.5, leg.tileY + 0.5, `Relic: ${r.title}`);
          }
        }
      });

      list.appendChild(card);
    }

    this.bodyEl.innerHTML = '';
    this.bodyEl.appendChild(list);
  }

  private renderOfflineTab(world: WorldState, currentTrack: TrackSpec | null): void {
    const digestsHtml =
      world.offlineHistory.length === 0
        ? `<div class="chron-empty">No offline catch-up passes recorded yet. State auto-saves atomically (dual-slot gzip, Schema v2) every 60s; press <strong>Shift+O</strong> to run a simulated +6h catch-up test.</div>`
        : world.offlineHistory
            .slice(0, 5)
            .map(
              (d) => `
          <div class="offline-card">
            <div class="offline-card-head">
              <span>AWAY FOR ${formatElapsedDuration(d.elapsedSec)}</span>
              <span class="gold">+${d.levelsGained} LVs · ${d.goldEarned.toLocaleString()}g · ${d.mvpKills} MVPs</span>
            </div>
            <ul>${d.highlights.map((h) => `<li>◆ ${escapeHtml(h)}</li>`).join('')}</ul>
          </div>`,
            )
            .join('');

    const mvpLogHtml =
      world.mvpKillLog.length === 0
        ? ''
        : `<div class="offline-card">
            <div class="offline-card-head">
              <span>MVP KILL LOG (LAST ${Math.min(5, world.mvpKillLog.length)})</span>
              <span class="violet">${world.mvpKillLog.length} RECORDED</span>
            </div>
            <ul>${world.mvpKillLog
              .slice(0, 5)
              .map(
                (k) =>
                  `<li>★ Lv.${k.bossLevel} ${escapeHtml(k.bossName)} — slain by <strong>${escapeHtml(k.slayerHandle)}</strong>${k.slayerGuild ? ` &lt;${escapeHtml(k.slayerGuild)}&gt;` : ''}</li>`,
              )
              .join('')}</ul>
          </div>`;

    const bountiesHtml =
      world.bounties.length === 0
        ? ''
        : `<div class="offline-card">
            <div class="offline-card-head">
              <span>ACTIVE OUTLAW BOUNTIES</span>
              <span class="outlaw">${world.bounties.length} WANTED</span>
            </div>
            <ul>${world.bounties
              .slice(0, 5)
              .map(
                (b) =>
                  `<li>☠ <strong class="outlaw">${escapeHtml(b.rogueHandle)}</strong> — <span class="gold">${b.rewardGold}g</span> (${b.offenses} offense${b.offenses > 1 ? 's' : ''}) near (${Math.round(b.lastSeenX)}, ${Math.round(b.lastSeenY)})</li>`,
              )
              .join('')}</ul>
          </div>`;

    this.bodyEl.innerHTML = `
      <div class="world-metrics-grid">
        <div class="digest-stat"><span>WORLD SEED · SCHEMA</span><strong>${world.seed} · v2${world.migratedFromV1 ? ' ✓' : ''}</strong></div>
        <div class="digest-stat"><span>POPULATION</span><strong>${world.agents.length} / 1,500</strong></div>
        <div class="digest-stat"><span>CHUNKS / LANDMARKS</span><strong>${world.chunks.getLoadedChunkCount()} / ${world.chunks.landmarks.length}</strong></div>
        <div class="digest-stat"><span>OUTPOSTS / BANNERS</span><strong>${world.outposts.length} / ${world.guildBanners.length}</strong></div>
        <div class="digest-stat"><span>RELICS / BOUNTIES</span><strong class="gold">${world.relics.length} / ${world.bounties.length}</strong></div>
        <div class="digest-stat"><span>GOLD SUNK</span><strong class="gold">${world.totalGoldSunk.toLocaleString()}g</strong></div>
      </div>
      <div class="soundtrack-strip">
        ♪ SOUNDTRACK ENGINE: <strong>30 PROCEDURAL JRPG TRACKS</strong> · ACTIVE: <span class="cyan">${currentTrack ? `#${currentTrack.id} ${escapeHtml(currentTrack.title)} (${currentTrack.bpm} BPM)` : '—'}</span>
      </div>
      ${bountiesHtml}
      ${mvpLogHtml}
      ${digestsHtml}
    `;
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
