import './ui/styles.css';
import { ChiptuneSynth } from './audio/ChiptuneSynth';
import { MusicDirector } from './audio/MusicDirector';
import { GameLoop } from './core/GameLoop';
import { runOfflineCatchUp } from './persistence/OfflineSim';
import {
  hydrateWorldFromSnapshot,
  loadWorldSnapshot,
  saveWorldSnapshot,
} from './persistence/Storage';
import { Camera } from './render/Camera';
import { SpriteAtlas } from './render/SpriteAtlas';
import { WorldRenderer } from './render/WorldRenderer';
import { populateInitialWorld, spawnFieldMonsters } from './sim/AgentFactory';
import { AIScheduler } from './sim/AIScheduler';
import { AnomalySystem } from './sim/AnomalySystem';
import { CombatSystem } from './sim/CombatSystem';
import { DungeonSystem } from './sim/DungeonSystem';
import { EconomySystem } from './sim/EconomySystem';
import { EndgameSystem } from './sim/EndgameSystem';
import { SocialSystem } from './sim/SocialSystem';
import { WorldState } from './sim/WorldState';
import { WatcherHUD } from './ui/WatcherHUD';
import { BiomeEvolution } from './world/BiomeEvolution';
import { PioneerExpansion } from './world/PioneerExpansion';

async function boot(): Promise<void> {
  const canvas = document.getElementById('world-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root') as HTMLElement | null;
  if (!canvas || !hudRoot) {
    throw new Error('Missing #world-canvas or #hud-root mount elements');
  }

  // 1. Procedural 8-bit Sprite Atlas (100% offline, pixel-matrix generated)
  const atlas = new SpriteAtlas();

  // 2. Simulation Systems
  const combat = new CombatSystem();
  const economy = new EconomySystem();
  const social = new SocialSystem();
  const dungeon = new DungeonSystem(combat);
  const endgame = new EndgameSystem(combat);
  const biomeEvolution = new BiomeEvolution();
  const pioneer = new PioneerExpansion(biomeEvolution);
  const anomaly = new AnomalySystem();
  const ai = new AIScheduler(combat, economy, endgame, pioneer);

  // 3. Load Dual-Slot Atomic IndexedDB Snapshot & Run Δt Offline Catch-Up
  const savedSnap = await loadWorldSnapshot();
  const world = new WorldState(savedSnap?.worldSeed ?? 20020815);
  let offlineDigest = null;

  if (savedSnap) {
    hydrateWorldFromSnapshot(world, savedSnap);
    spawnFieldMonsters(world);
    const rawDeltaSec = (Date.now() - savedSnap.savedAt) / 1000;
    offlineDigest = runOfflineCatchUp(world, pioneer, rawDeltaSec);
  } else {
    populateInitialWorld(world, 150);
  }

  world.rebuildSpatialHashes();

  // Quietly seed subtle outer-frontier anomalies (|cx|+|cy| >= 2, zero UI fanfare)
  anomaly.seedInitialFrontier(world);

  // 4. 30-Track Procedural JRPG Web Audio Engine (Muted by default)
  const synth = new ChiptuneSynth();
  const musicDirector = new MusicDirector(synth);

  // 5. Camera & Strictly Culled 60 FPS Renderer
  const camera = new Camera();
  const renderer = new WorldRenderer(canvas, atlas);

  camera.attach(canvas, {
    onUserPan: () => {
      world.selectedAgentId = null;
    },
    onCanvasClick: (tileX, tileY) => {
      const hitRadius = Math.max(0.85, 1.5 / Math.max(0.8, camera.zoom));

      // Priority 1: Hooded Wanderer frontier anomaly (glitched [REDACTED] Telemetry Card)
      const wanderer = world.anomalies.find(
        (an) =>
          an.kind === 'hooded_wanderer' &&
          an.dissolving === undefined &&
          Math.hypot(an.x - tileX, an.y - tileY) <= hitRadius * 1.15,
      );
      if (wanderer) {
        world.selectedAgentId = null;
        world.selectedTombstoneId = null;
        world.selectedAnomalyId = wanderer.id;
        return;
      }

      // Priority 2: Clickable 16x16 MVP Boss Tombstone
      const tomb = world.tombstones.find(
        (t) => Math.hypot(t.x - tileX, t.y - tileY) <= hitRadius * 1.1,
      );
      if (tomb) {
        world.selectedAgentId = null;
        world.selectedAnomalyId = null;
        world.selectedTombstoneId = tomb.id;
        return;
      }

      // Priority 3: O(1) SpatialHash Click-to-Follow agent hit-testing
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      const hit = world.agentHash.findNearest(
        tileX,
        tileY,
        hitRadius,
        (a) => a.online && a.activity !== 'offline' && a.activity !== 'in_dungeon',
      );
      world.selectedAgentId = hit ? hit.id : null;
    },
  });

  // 6. Passive Watcher HUD (Chronicle Drawer, Market Ledger, Audio Toggle, Server Ticker)
  const hud = new WatcherHUD(hudRoot, atlas, {
    onCenterPlaza: () => {
      world.selectedAgentId = null;
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      camera.glideTo(16, 16, 2.5);
    },
    onFollowRandom: () => {
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      const online = world.agents.filter(
        (a) => a.online && a.activity !== 'offline' && a.activity !== 'in_dungeon',
      );
      if (online.length === 0) return;
      const pick = online[Math.floor(Math.random() * online.length)];
      world.selectedAgentId = pick.id;
      if (camera.targetZoom < 2.2) camera.targetZoom = 2.6;
    },
    onZoomIn: () => camera.adjustZoom(1.25),
    onZoomOut: () => camera.adjustZoom(1 / 1.25),
    onClearFollow: () => {
      world.selectedAgentId = null;
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
    },
    onSelectTickerEvent: (ev, color) => {
      world.selectedAgentId = null;
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      camera.glideTo(ev.tileX, ev.tileY, Math.max(2.4, camera.targetZoom));
      world.setEventHighlight(ev.tileX, ev.tileY, ev.text, color);
    },
    onToggleAudio: () => synth.toggleMute(),
    onFocusAgent: (agentId) => {
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      world.selectedAgentId = agentId;
      if (camera.targetZoom < 2.4) camera.targetZoom = 2.6;
    },
    onGlideToCoords: (x, y, label) => {
      world.selectedAgentId = null;
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      camera.glideTo(x, y, Math.max(2.5, camera.targetZoom));
      world.setEventHighlight(x, y, label, '#f5c242');
    },
    onChronicleVisibility: (open) => {
      musicDirector.chronicleOpen = open;
    },
    onDigestVisibility: (open) => {
      musicDirector.offlineDigestOpen = open;
    },
  });

  hud.bindChronicleButton(() => world);
  synth.setOnTrackChange((track) => hud.showNowPlaying(track));

  // Present "While You Were Offline" digest modal if elapsed Δt >= 60s
  if (offlineDigest) {
    hud.showOfflineDigest(offlineDigest);
    void saveWorldSnapshot(world);
  }

  window.addEventListener('keydown', (e) => {
    // Dev verification shortcut: Shift + O triggers simulated +6 Hours Offline (36 macro-ticks)
    if (e.shiftKey && (e.key === 'O' || e.key === 'o')) {
      e.preventDefault();
      const simDigest = runOfflineCatchUp(world, pioneer, 6 * 3600);
      if (simDigest) {
        world.rebuildSpatialHashes();
        hud.showOfflineDigest(simDigest);
        void saveWorldSnapshot(world);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (hud.chronicle.isDigestOpen()) {
        hud.chronicle.closeOfflineDigest();
      } else if (hud.chronicle.isOpen()) {
        hud.chronicle.setOpen(false);
      } else {
        world.selectedAgentId = null;
        world.selectedTombstoneId = null;
        world.selectedAnomalyId = null;
      }
    } else if (e.key === '0' || e.key === 'Home') {
      world.selectedAgentId = null;
      world.selectedTombstoneId = null;
      world.selectedAnomalyId = null;
      camera.glideTo(16, 16, 2.5);
    } else if (e.key === '+' || e.key === '=') {
      camera.adjustZoom(1.2);
    } else if (e.key === '-') {
      camera.adjustZoom(1 / 1.2);
    }
  });

  window.addEventListener('resize', () => {
    camera.resize(window.innerWidth, window.innerHeight);
    renderer.resize(window.innerWidth, window.innerHeight);
  });

  // Auto-save dual-slot atomic snapshot every 60 seconds, plus immediately on visibilitychange (hidden) & pagehide
  let saveAccumulator = 0;
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void saveWorldSnapshot(world);
    }
  });
  window.addEventListener('pagehide', () => {
    void saveWorldSnapshot(world);
  });

  // Register offline-first PWA Service Worker in production builds
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => undefined);
    });
  }

  // 7. Decoupled 60 FPS Render + 30 Hz Fixed-Step Simulation Loop
  const loop = new GameLoop(
    {
      onSimTick: (dt) => {
        world.simTime += dt;
        world.rebuildSpatialHashes();
        economy.update(world, dt);
        social.update(world, dt);
        dungeon.update(world, dt);
        endgame.update(world, dt);
        pioneer.update(world, dt);
        biomeEvolution.update(world, dt);
        anomaly.update(world, dt);
        ai.update(world, dt);
        combat.updateMonsters(world, dt);
        world.updateVfx(dt);

        saveAccumulator += dt;
        if (saveAccumulator >= 60) {
          saveAccumulator = 0;
          void saveWorldSnapshot(world);
        }
      },
      onRender: (dt, elapsedSec, fps) => {
        const followTarget = world.getAgentById(world.selectedAgentId);
        const validFollow =
          followTarget &&
          followTarget.online &&
          followTarget.activity !== 'offline' &&
          followTarget.activity !== 'in_dungeon'
            ? followTarget
            : null;
        camera.update(dt, validFollow);
        musicDirector.update(world, camera, dt);
        renderer.render(world, camera, elapsedSec);
        hud.update(world, camera, fps, elapsedSec);
      },
    },
    30,
  );

  loop.start();
}

void boot();
