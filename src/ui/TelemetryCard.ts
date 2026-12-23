import type { Agent } from '../types/agent';
import { MASTER_ITEMS } from '../types/economy';
import type { BossTombstone, FrontierAnomaly } from '../types/endgame';
import type { SpriteAtlas } from '../render/SpriteAtlas';

/**
 * Compact Lock-On Follow Telemetry Card (Phase 3).
 * Supports inspecting:
 * 1. Any Autonomous Agent (Handle, Guild, Spouse, Class, Level, Gear, Pet Evolution, Objective, Memory)
 * 2. Any 16x16 MVP Boss Tombstone (Boss Name, Slayer Handle/Guild, Timestamp, Remaining Time)
 * 3. The Hooded Wanderer Frontier Anomaly (Glitched Lv. ??? / OBJECTIVE: [REDACTED] card)
 */
export class TelemetryCard {
  readonly element: HTMLElement;
  private readonly atlas: SpriteAtlas;
  private readonly portraitCanvas: HTMLCanvasElement;
  private readonly portraitCtx: CanvasRenderingContext2D;
  private readonly handleEl: HTMLDivElement;
  private readonly guildEl: HTMLDivElement;
  private readonly subEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly xpTextEl: HTMLSpanElement;
  private readonly xpFillEl: HTMLDivElement;
  private readonly goldEl: HTMLDivElement;
  private readonly weaponEl: HTMLDivElement;
  private readonly armorEl: HTMLDivElement;
  private readonly petEl: HTMLDivElement;
  private readonly objectiveEl: HTMLDivElement;
  private readonly coordsEl: HTMLDivElement;
  private readonly bagEl: HTMLDivElement;
  private readonly memoryListEl: HTMLUListElement;

  private lastSignature = '';

  constructor(atlas: SpriteAtlas, onClose: () => void) {
    this.atlas = atlas;

    this.element = document.createElement('aside');
    this.element.className = 'telemetry-card';
    this.element.setAttribute('aria-label', 'Agent Telemetry Card');
    this.element.innerHTML = `
      <div class="telemetry-header">
        <canvas class="telemetry-portrait" width="48" height="48"></canvas>
        <div class="telemetry-identity">
          <div class="telemetry-handle" data-field="handle">—</div>
          <div class="telemetry-guild" data-field="guild"></div>
          <div class="telemetry-sub" data-field="sub">—</div>
        </div>
        <button class="telemetry-close" type="button" title="Close Inspector (Esc)">×</button>
      </div>
      <div class="telemetry-body">
        <div class="bar-block">
          <div class="bar-row"><span>HP</span><span data-field="hp-text">0/0</span></div>
          <div class="bar-track"><div class="bar-fill hp" data-field="hp-fill" style="width:100%"></div></div>
        </div>
        <div class="bar-block">
          <div class="bar-row"><span>EXP</span><span data-field="xp-text">0/0</span></div>
          <div class="bar-track"><div class="bar-fill xp" data-field="xp-fill" style="width:0%"></div></div>
        </div>
        <div class="telemetry-objective">
          <div class="telemetry-label">Current AI Objective</div>
          <div class="telemetry-val" data-field="objective">—</div>
        </div>
        <div class="telemetry-grid">
          <div class="telemetry-cell">
            <div class="telemetry-label">Weapon</div>
            <div class="telemetry-val" data-field="weapon">—</div>
          </div>
          <div class="telemetry-cell">
            <div class="telemetry-label">Armor</div>
            <div class="telemetry-val" data-field="armor">—</div>
          </div>
          <div class="telemetry-cell">
            <div class="telemetry-label">Gold</div>
            <div class="telemetry-val gold" data-field="gold">0g</div>
          </div>
          <div class="telemetry-cell">
            <div class="telemetry-label">Pet</div>
            <div class="telemetry-val" data-field="pet">None</div>
          </div>
        </div>
        <div class="telemetry-cell">
          <div class="telemetry-label">Satchel &amp; Position</div>
          <div class="telemetry-val" data-field="bag">—</div>
          <div class="telemetry-val telemetry-muted" data-field="coords">—</div>
        </div>
        <div class="telemetry-memory">
          <div class="telemetry-label">Recent Memory Log</div>
          <ul class="memory-list" data-field="memory"></ul>
        </div>
      </div>
    `;

    this.portraitCanvas = this.element.querySelector('.telemetry-portrait')!;
    const pCtx = this.portraitCanvas.getContext('2d');
    if (!pCtx) throw new Error('Portrait canvas context failed');
    this.portraitCtx = pCtx;
    this.portraitCtx.imageSmoothingEnabled = false;

    this.handleEl = this.element.querySelector('[data-field="handle"]')!;
    this.guildEl = this.element.querySelector('[data-field="guild"]')!;
    this.subEl = this.element.querySelector('[data-field="sub"]')!;
    this.hpTextEl = this.element.querySelector('[data-field="hp-text"]')!;
    this.hpFillEl = this.element.querySelector('[data-field="hp-fill"]')!;
    this.xpTextEl = this.element.querySelector('[data-field="xp-text"]')!;
    this.xpFillEl = this.element.querySelector('[data-field="xp-fill"]')!;
    this.goldEl = this.element.querySelector('[data-field="gold"]')!;
    this.weaponEl = this.element.querySelector('[data-field="weapon"]')!;
    this.armorEl = this.element.querySelector('[data-field="armor"]')!;
    this.petEl = this.element.querySelector('[data-field="pet"]')!;
    this.objectiveEl = this.element.querySelector('[data-field="objective"]')!;
    this.bagEl = this.element.querySelector('[data-field="bag"]')!;
    this.coordsEl = this.element.querySelector('[data-field="coords"]')!;
    this.memoryListEl = this.element.querySelector('[data-field="memory"]')!;

    const closeBtn = this.element.querySelector('.telemetry-close')!;
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClose();
    });
  }

  update(
    agent: Agent | null,
    tombstone: BossTombstone | null,
    anomaly: FrontierAnomaly | null,
    simTime: number,
  ): void {
    // Mode 1: Glitched Anomaly Card (The Hooded Wanderer)
    if (anomaly && anomaly.kind === 'hooded_wanderer') {
      this.element.classList.add('open', 'glitched');
      const rect = this.atlas.get('prop:hooded_wanderer');
      this.portraitCtx.clearRect(0, 0, 48, 48);
      this.atlas.drawSprite(this.portraitCtx, rect, 0, 0, 48, 48);
      this.portraitCtx.fillStyle = 'rgba(152, 105, 255, 0.25)';
      this.portraitCtx.fillRect(0, Math.floor((simTime * 36) % 48), 48, 3);

      const sig = `anom:${anomaly.id}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      this.handleEl.textContent = '???';
      this.guildEl.textContent = '<UNREGISTERED_ENTITY>';
      this.subEl.textContent = 'Lv. ??? · [ERR_CLASS_NULL]';
      this.hpTextEl.textContent = '??? / ???';
      this.hpFillEl.style.width = '100%';
      this.hpFillEl.classList.remove('low');
      this.xpTextEl.textContent = 'NaN';
      this.xpFillEl.style.width = '66%';
      this.objectiveEl.textContent = 'OBJECTIVE: [REDACTED]';
      this.weaponEl.textContent = '[DATA_CORRUPT]';
      this.armorEl.textContent = 'Tattered Shroud';
      this.goldEl.textContent = '0xFFFFg';
      this.petEl.textContent = 'None';
      this.bagEl.textContent = 'Trace unavailable';
      this.coordsEl.textContent = `(${Math.floor(anomaly.x)}, ${Math.floor(anomaly.y)}) · SILENT`;
      this.memoryListEl.innerHTML = `
        <li><span class="memory-time">[??:??]</span>0x00A7 SHARD CHECKSUM MISMATCH</li>
        <li><span class="memory-time">[??:??]</span>Standing motionless beside ancient ruins</li>
        <li><span class="memory-time">[??:??]</span>Proximity trigger active (&lt; 3 tiles)</li>
      `;
      return;
    }

    this.element.classList.remove('glitched');

    // Mode 2: MVP Boss Tombstone Inspector
    if (tombstone) {
      this.element.classList.add('open');
      const rect = this.atlas.get('prop:tombstone');
      this.portraitCtx.clearRect(0, 0, 48, 48);
      this.atlas.drawSprite(this.portraitCtx, rect, 0, 0, 48, 48);

      const remSec = Math.max(0, Math.floor(tombstone.expiresAt - simTime));
      const sig = `tomb:${tombstone.id}|${remSec}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const mins = Math.floor(tombstone.killedAt / 60);
      const secs = Math.floor(tombstone.killedAt % 60);
      const killedStamp = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const remM = Math.floor(remSec / 60);
      const remS = remSec % 60;

      this.handleEl.textContent = `† ${tombstone.bossName}`;
      this.guildEl.textContent = tombstone.slayerGuild
        ? `Slain by ${tombstone.slayerHandle} <${tombstone.slayerGuild}>`
        : `Slain by ${tombstone.slayerHandle}`;
      this.subEl.textContent = `MVP Boss Memorial · Lv.${tombstone.bossLevel}`;
      this.hpTextEl.textContent = 'DEFEATED';
      this.hpFillEl.style.width = '0%';
      this.xpTextEl.textContent = `Memorial ${remM}m ${String(remS).padStart(2, '0')}s`;
      this.xpFillEl.style.width = `${Math.min(100, (remSec / 600) * 100).toFixed(1)}%`;
      this.objectiveEl.textContent = `Slain at [${killedStamp}] by ${tombstone.slayerHandle}`;
      this.weaponEl.textContent = 'MVP Trophy';
      this.armorEl.textContent = 'Stone Marker';
      this.goldEl.textContent = '—';
      this.petEl.textContent = '—';
      this.bagEl.textContent = `World Coordinates (${Math.floor(tombstone.x)}, ${Math.floor(tombstone.y)})`;
      this.coordsEl.textContent = `Persists 10 minutes after defeat`;
      this.memoryListEl.innerHTML = `
        <li><span class="memory-time">[${killedStamp}]</span>${tombstone.bossName} fell in battle</li>
        <li><span class="memory-time">[MVP]</span>Killing blow: ${tombstone.slayerHandle}${tombstone.slayerGuild ? ` <${tombstone.slayerGuild}>` : ''}</li>
      `;
      return;
    }

    // Mode 3: Autonomous Agent Telemetry Card
    if (!agent) {
      this.element.classList.remove('open');
      this.lastSignature = '';
      return;
    }

    this.element.classList.add('open');

    const pose: 'walk0' | 'walk1' | 'sit' =
      agent.activity === 'sitting' || agent.activity === 'vending'
        ? 'sit'
        : Math.floor(agent.walkPhase) % 2 === 0
          ? 'walk0'
          : 'walk1';
    const rect = this.atlas.getClassSprite(agent.agentClass, agent.tintIndex, pose, 1);
    this.portraitCtx.clearRect(0, 0, 48, 48);
    this.portraitCtx.imageSmoothingEnabled = false;
    this.atlas.drawSprite(this.portraitCtx, rect, 0, 0, 48, 48);

    const sig = `${agent.id}|${agent.level}|${agent.hp}|${agent.xp}|${agent.gold}|${agent.gear.plus}|${agent.guildTag ?? ''}|${agent.spouseHandle ?? ''}|${agent.mvpKills}|${agent.pet?.stage ?? ''}|${agent.pet?.combatTicks ?? 0}|${agent.inventoryCount}|${agent.activity}|${agent.objectiveText}|${Math.floor(agent.x)},${Math.floor(agent.y)}|${agent.memory.length}|${agent.memory[0]?.text ?? ''}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    this.handleEl.textContent = agent.handle;
    const guildStr = agent.guildTag ? `<${agent.guildTag}>` : 'Solo Adventurer';
    const spouseStr = agent.spouseHandle ? ` · ♥ ${agent.spouseHandle}` : '';
    const mvpStr = agent.mvpKills > 0 ? ` · ★${agent.mvpKills} MVP` : '';
    this.guildEl.textContent = `${guildStr}${spouseStr}${mvpStr}`;
    this.subEl.textContent = `Lv.${agent.level} ${agent.agentClass} · ${agent.archetype}`;

    const hpPct = Math.max(0, Math.min(100, (agent.hp / agent.maxHp) * 100));
    this.hpTextEl.textContent = `${agent.hp}/${agent.maxHp}`;
    this.hpFillEl.style.width = `${hpPct.toFixed(1)}%`;
    this.hpFillEl.classList.toggle('low', hpPct < 40);

    const xpPct = Math.max(0, Math.min(100, (agent.xp / agent.xpToNext) * 100));
    this.xpTextEl.textContent = `${agent.xp}/${agent.xpToNext}`;
    this.xpFillEl.style.width = `${xpPct.toFixed(1)}%`;

    this.objectiveEl.textContent = agent.objectiveText;
    this.weaponEl.textContent =
      agent.gear.plus > 0
        ? `+${agent.gear.plus} ${agent.gear.weapon}`
        : agent.gear.weapon;
    this.armorEl.textContent = agent.gear.armor;
    this.goldEl.textContent = `${agent.gold.toLocaleString()}g`;
    this.petEl.textContent = agent.pet
      ? agent.pet.stage === 'adult'
        ? `${agent.pet.name} (Adult +10%)`
        : `${agent.pet.name} (${agent.pet.stage} ${agent.pet.combatTicks}t)`
      : 'None';

    if (agent.inventory.length === 0) {
      this.bagEl.textContent = 'Empty satchel';
    } else {
      const preview = agent.inventory
        .slice(0, 3)
        .map((s) => {
          const def = MASTER_ITEMS[s.itemId];
          const p = s.plus ? `+${s.plus} ` : '';
          return `${p}${def.name}×${s.qty}`;
        })
        .join(', ');
      this.bagEl.textContent = preview;
    }

    this.coordsEl.textContent = `(${Math.floor(agent.x)}, ${Math.floor(agent.y)}) · ${agent.activity.toUpperCase()}`;

    this.memoryListEl.innerHTML = '';
    for (let i = 0; i < Math.min(6, agent.memory.length); i++) {
      const m = agent.memory[i];
      const li = document.createElement('li');
      const mins = Math.floor(m.time / 60);
      const secs = Math.floor(m.time % 60);
      const stamp = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const timeSpan = document.createElement('span');
      timeSpan.className = 'memory-time';
      timeSpan.textContent = `[${stamp}]`;
      li.appendChild(timeSpan);
      li.appendChild(document.createTextNode(m.text));
      this.memoryListEl.appendChild(li);
    }
  }
}
