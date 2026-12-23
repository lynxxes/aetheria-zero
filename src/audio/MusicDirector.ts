import type { Camera } from '../render/Camera';
import type { WorldState } from '../sim/WorldState';
import { CHUNK_SIZE, TileType } from '../types/world';
import type { ChiptuneSynth } from './ChiptuneSynth';

/**
 * Revised 30-Track Dynamic JRPG Soundtrack Director.
 *
 * Polls the camera viewport every 500ms against the updated 6-tier priority hierarchy
 * (holding the 3.5s hysteresis anti-whiplash lock and 2.0s equal-power crossfade):
 *  0. Special UI overlays (Offline Digest -> #30 Aetheria Prelude; Chronicle -> #28 Hall of Legends)
 *  1. Frontier Anomaly visible in viewport -> #29 Signal Corruption
 *  2. MVP Field Boss on screen or Follow-Cam locked on boss fighter -> #20–#23
 *  3. Plaza Wedding active in viewport -> #6 Bells of the Plaza
 *  4. Regular Battle / Skirmish (Follow-Cam in combat or 4+ fights at Close Zoom) -> #15–#19
 *  5. Water Temple / Chaos Gate (Water Temple POI centered -> #12 Sunken Sanctum, or inspecting Chaos Gate party -> #24–#26)
 *  6. Town / Outpost / Derived 5-Axis Biome at viewport center -> #1–#5, #7–#11, #13–#14, #27, #28
 */
export class MusicDirector {
  private readonly synth: ChiptuneSynth;
  private pollAccumulator = 0;
  private candidateTrackId: number | null = null;
  private candidateHoldSec = 0;

  chronicleOpen = false;
  offlineDigestOpen = false;

  constructor(synth: ChiptuneSynth) {
    this.synth = synth;
  }

  update(world: WorldState, camera: Camera, dt: number): void {
    this.pollAccumulator += dt;
    if (this.pollAccumulator < 0.5) return;
    const elapsed = this.pollAccumulator;
    this.pollAccumulator = 0;

    const desiredId = this.selectDesiredTrackId(world, camera);
    const activeId = this.synth.getCurrentTrack().id;

    if (desiredId === activeId) {
      this.candidateTrackId = null;
      this.candidateHoldSec = 0;
      return;
    }

    const requiredHold =
      this.offlineDigestOpen || this.chronicleOpen ? 0.5 : 3.5;

    if (this.candidateTrackId === desiredId) {
      this.candidateHoldSec += elapsed;
      if (this.candidateHoldSec >= requiredHold) {
        this.synth.transitionToTrack(desiredId, 2.0);
        this.candidateTrackId = null;
        this.candidateHoldSec = 0;
      }
    } else {
      this.candidateTrackId = desiredId;
      this.candidateHoldSec = elapsed;
    }
  }

  private selectDesiredTrackId(world: WorldState, camera: Camera): number {
    // Special Overlay Overrides
    if (this.offlineDigestOpen) return 30; // Aetheria Prelude
    if (this.chronicleOpen) return 28; // Hall of Legends

    const b = world.viewportBounds;
    const inView = (x: number, y: number, pad = 0) =>
      x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad;

    const followed = world.getAgentById(world.selectedAgentId);

    // PRIORITY 1: Frontier Anomaly visible in viewport -> #29 Signal Corruption
    if (world.selectedAnomalyId) return 29;
    for (const an of world.anomalies) {
      if (an.dissolving === undefined && inView(an.x, an.y, -1)) {
        return 29;
      }
    }

    // PRIORITY 2: Active MVP Field Boss on screen or Follow-Cam locked on boss fighter -> #20–#23
    const boss = world.activeMvpBoss;
    if (
      boss &&
      boss.alive &&
      (inView(boss.x, boss.y, 1) || followed?.activity === 'boss_hunt')
    ) {
      switch (boss.bossId) {
        case 'sovereign_slime': return 20; // Crown of Ooze
        case 'fenrir_prime': return 21; // Howl of Silver
        case 'obsidian_golem': return 22; // Colossus of Stone
        case 'dread_archlich': return 23; // Requiem of the Lich
      }
    }

    // PRIORITY 3: Plaza Wedding active in viewport -> #6 Bells of the Plaza
    if (world.activeWedding && inView(world.activeWedding.tileX, world.activeWedding.tileY, 2)) {
      return 6;
    }

    // PRIORITY 4: Regular Battle / Skirmish -> #15–#19
    if (followed && followed.activity === 'fighting') {
      if (followed.hp / followed.maxHp < 0.25) return 19; // Last Stand
      const alliesFighting = world.agentHash.queryRadius(
        followed.x,
        followed.y,
        6,
        (a) => a.activity === 'fighting',
      ).length;
      if (alliesFighting >= 3) return 18; // United Front
      if (followed.level <= 15) return 15; // First Blade
      if (followed.level <= 40) return 16; // Woodland Ambush
      return 17; // Frontier Clash
    }

    if (camera.getLodMode() === 'close') {
      let visibleCombats = 0;
      let avgLevel = 0;
      for (const a of world.agents) {
        if (a.online && a.activity === 'fighting' && inView(a.x, a.y)) {
          visibleCombats++;
          avgLevel += a.level;
        }
      }
      if (visibleCombats >= 4) {
        avgLevel /= visibleCombats;
        if (visibleCombats >= 6) return 18; // United Front
        if (avgLevel <= 15) return 15; // First Blade
        if (avgLevel <= 40) return 16; // Woodland Ambush
        return 17; // Frontier Clash
      }
    }

    // PRIORITY 5: Water Temple POI centered in viewport -> #12 Sunken Sanctum,
    // OR inspecting an active Chaos Gate party -> #24–#26 (consolidated)
    for (const lm of world.chunks.landmarks) {
      if (
        lm.kind === 'water_temple' &&
        Math.hypot(camera.x - lm.centerX, camera.y - lm.centerY) <= 10
      ) {
        return 12; // Sunken Sanctum
      }
    }

    if (followed && followed.dungeonId) {
      const d = world.activeDungeons.find((inst) => inst.id === followed.dungeonId);
      if (d) {
        if (d.prefix === 'Corrupted' || d.prefix === 'Shattered') {
          return 26; // Corrupted Citadel
        }
        if (d.theme === 'Verdant' || d.theme === 'Gilded' || d.prefix === 'Silent') {
          return 24; // Gilded Crypt
        }
        return 25; // Abyssal Spire (Ashen / Abyssal / Frozen)
      }
    }

    // PRIORITY 6: Town / Outpost / Derived 5-Axis Biome at viewport center
    const cx = Math.floor(camera.x / CHUNK_SIZE);
    const cy = Math.floor(camera.y / CHUNK_SIZE);

    // Inside Root Town Chunk (0,0)
    if (cx === 0 && cy === 0) {
      if (Math.hypot(camera.x - 16, camera.y - 15) <= 2.6 && camera.zoom >= 2.2) {
        return 27; // The Chaos Gate
      }
      for (const leg of world.retiredLegends) {
        if (Math.hypot(camera.x - leg.tileX, camera.y - leg.tileY) <= 2.8 && camera.zoom >= 2.2) {
          return 28; // Hall of Legends
        }
      }
      if (camera.y >= 24.5) {
        return 3; // South Gate Breeze
      }
      if (camera.y >= 11.5 && camera.y <= 18 && (camera.x <= 11 || camera.x >= 20.5)) {
        return 4; // Vending Lane Bustle
      }
      const isTwilight = world.timeOfDay >= 0.7 || world.timeOfDay < 0.22;
      return isTwilight ? 2 : 1; // Root Town Twilight / Root Town Morning
    }

    // Player-built Frontier Outpost
    for (const outpost of world.outposts) {
      if (outpost.cx === cx && outpost.cy === cy) {
        return 5; // Frontier Outpost
      }
    }

    // Derived 5-Axis Biomes & Macro-Landmarks (#7–#14)
    const centerTile = world.chunks.getTileAt(camera.x, camera.y);
    if (centerTile === TileType.WaterTempleFloor) {
      return 12; // Sunken Sanctum
    }
    if (centerTile === TileType.ZigguratStone || centerTile === TileType.RainforestFloor || centerTile === TileType.JungleCanopy || centerTile === TileType.ExoticHerb) {
      return 9; // Emerald Canopy
    }
    if (centerTile === TileType.FrozenKeepFloor || centerTile === TileType.Snow || centerTile === TileType.FrostedPine) {
      return 10; // Frostbound Drift
    }
    if (
      centerTile === TileType.DeepOcean ||
      centerTile === TileType.CoastalShoal ||
      centerTile === TileType.Sand ||
      centerTile === TileType.PalmTree ||
      centerTile === TileType.Dock
    ) {
      return 11; // Sunlit Archipelago
    }

    const chunk = world.chunks.getChunk(cx, cy);
    if (chunk?.biome === 'rainforest') return 9; // Emerald Canopy
    if (chunk?.biome === 'snow') return 10; // Frostbound Drift
    if (chunk?.biome === 'ocean' || chunk?.biome === 'island') return 11; // Sunlit Archipelago
    if (chunk?.biome === 'ruins' || cy === -1) return 14; // Sunken Pillars
    if (chunk?.biome === 'forest') return 8; // Whispering Timber
    if (Math.abs(cx) + Math.abs(cy) >= 2) return 13; // Iron Ridge (Rocky Frontier / Alpine Peaks)

    return 7; // Verdant Overworld (Plains / Starter fields)
  }
}
