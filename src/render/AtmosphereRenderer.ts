import type { WorldState } from '../sim/WorldState';
import { CHUNK_SIZE, TILE_SIZE, TileType } from '../types/world';
import type { Camera } from './Camera';
import type { SpriteAtlas } from './SpriteAtlas';

export type WeatherMode = 'clear' | 'snow' | 'rain' | 'embers';

export const STATIC_CAMPFIRES: ReadonlyArray<{ x: number; y: number }> = [
  { x: 12.5, y: 27.5 }, // South Gate Lawn West Campfire
  { x: 19.5, y: 27.5 }, // South Gate Lawn East Campfire
];

const VENDING_LANTERNS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 6.5, y: 13.5 },
  { x: 10.5, y: 13.5 },
  { x: 22.5, y: 13.5 },
  { x: 26.5, y: 13.5 },
  { x: 6.5, y: 16.5 },
  { x: 26.5, y: 16.5 },
];

const PARTICLE_POOL_SIZE = 150;

export function formatTimeOfDay(t: number): { hhmm: string; phase: 'NIGHT' | 'DAWN' | 'DAY' | 'DUSK'; icon: string } {
  const norm = ((t % 1) + 1) % 1;
  const totalMins = Math.floor(norm * 24 * 60);
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  const hhmm = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  if (norm >= 0.18 && norm < 0.3) return { hhmm, phase: 'DAWN', icon: '◐' };
  if (norm >= 0.3 && norm < 0.7) return { hhmm, phase: 'DAY', icon: '☀' };
  if (norm >= 0.7 && norm < 0.82) return { hhmm, phase: 'DUSK', icon: '◑' };
  return { hhmm, phase: 'NIGHT', icon: '☾' };
}

/**
 * Day/Night Lighting Pass, Pre-Rendered 48x48 Additive Light Halos,
 * and Zero-Allocation 150-Particle Biome Weather Engine.
 */
export class AtmosphereRenderer {
  private readonly atlas: SpriteAtlas;

  // Fixed zero-allocation particle pool (150 particles)
  private readonly px = new Float32Array(PARTICLE_POOL_SIZE);
  private readonly py = new Float32Array(PARTICLE_POOL_SIZE);
  private readonly vx = new Float32Array(PARTICLE_POOL_SIZE);
  private readonly vy = new Float32Array(PARTICLE_POOL_SIZE);
  private readonly size = new Uint8Array(PARTICLE_POOL_SIZE);
  private poolInitialized = false;
  private activeWeather: WeatherMode = 'clear';

  constructor(atlas: SpriteAtlas) {
    this.atlas = atlas;
  }

  getActiveWeather(): WeatherMode {
    return this.activeWeather;
  }

  /**
   * Advances the 24-minute Day/Night cycle (or syncs to real-world local clock).
   */
  updateClock(world: WorldState, dt: number): void {
    if (world.syncLocalClock) {
      const now = new Date();
      world.timeOfDay =
        (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400;
    } else {
      // Full 24-minute day/night cycle = 1440 seconds
      world.timeOfDay = (world.timeOfDay + dt / 1440) % 1;
    }
  }

  /**
   * Renders:
   * 1. Biome weather particles (zero-allocation 150-particle pool)
   * 2. Full-viewport Day/Night multiply lighting tint
   * 3. Additive ('lighter') 48x48 pre-rendered light halos at Dusk/Night
   */
  render(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    camera: Camera,
    dt: number,
    elapsedSec: number,
  ): void {
    const w = camera.viewportWidth;
    const h = camera.viewportHeight;
    const pxPerTile = TILE_SIZE * camera.zoom;
    const offsetX = w * 0.5 - camera.x * pxPerTile;
    const offsetY = h * 0.5 - camera.y * pxPerTile;

    // 1. BIOME WEATHER PARTICLES (strictly inside viewport)
    const desiredWeather = this.detectViewportWeather(world, camera);
    if (!this.poolInitialized || desiredWeather !== this.activeWeather) {
      this.activeWeather = desiredWeather;
      this.resetParticlePool(w, h, desiredWeather);
      this.poolInitialized = true;
    }
    if (this.activeWeather !== 'clear') {
      this.updateAndDrawWeather(ctx, w, h, dt, this.activeWeather);
    }

    // 2. DAY / NIGHT MULTIPLY LIGHTING PASS
    const light = this.computeLightingTint(world.timeOfDay);
    if (light.multiplyColor) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = light.multiplyColor;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 3. PRE-RENDERED 48x48 ADDITIVE LIGHT HALOS AT DUSK / NIGHT
    if (light.haloStrength > 0.02) {
      this.renderLightHalos(
        ctx,
        world,
        camera,
        offsetX,
        offsetY,
        pxPerTile,
        elapsedSec,
        light.haloStrength,
      );
    }
  }

  private computeLightingTint(t: number): {
    multiplyColor: string | null;
    haloStrength: number;
  } {
    const norm = ((t % 1) + 1) % 1;

    // Full Day (0.30..0.70): Transparent (no multiply pass)
    if (norm >= 0.3 && norm < 0.7) {
      return { multiplyColor: null, haloStrength: 0 };
    }

    // Dawn (0.18..0.30) -> warm amber/violet transition from Night to Day
    if (norm >= 0.18 && norm < 0.3) {
      const p = (norm - 0.18) / 0.12; // 0 = night edge, 1 = day edge
      const alpha = Math.sin(p * Math.PI) * 0.22;
      const nightBlend = Math.max(0, 1 - p * 2);
      if (nightBlend > 0.35) {
        return {
          multiplyColor: `rgba(25, 30, 75, ${(nightBlend * 0.48).toFixed(3)})`,
          haloStrength: 0.75 * nightBlend + 0.25,
        };
      }
      return {
        multiplyColor: `rgba(255, 160, 110, ${Math.max(0.06, alpha).toFixed(3)})`,
        haloStrength: (1 - p) * 0.7,
      };
    }

    // Dusk (0.70..0.82) -> warm amber/violet transition from Day to Night
    if (norm >= 0.7 && norm < 0.82) {
      const p = (norm - 0.7) / 0.12; // 0 = day edge, 1 = night edge
      const alpha = Math.sin(p * Math.PI) * 0.22;
      if (p > 0.72) {
        const np = (p - 0.72) / 0.28;
        return {
          multiplyColor: `rgba(25, 30, 75, ${(0.22 + np * 0.26).toFixed(3)})`,
          haloStrength: 0.6 + np * 0.4,
        };
      }
      return {
        multiplyColor: `rgba(255, 160, 110, ${Math.max(0.08, alpha).toFixed(3)})`,
        haloStrength: p * 0.75,
      };
    }

    // Full Night (0.82..1.0 and 0.0..0.18): Deep indigo multiply tint
    return {
      multiplyColor: 'rgba(25, 30, 75, 0.48)',
      haloStrength: 1.0,
    };
  }

  private renderLightHalos(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    camera: Camera,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
    strength: number,
  ): void {
    const b = world.viewportBounds;
    const inView = (tx: number, ty: number) =>
      tx >= b.minX - 3 && tx <= b.maxX + 3 && ty >= b.minY - 3 && ty <= b.maxY + 3;

    const flicker = 0.92 + Math.sin(elapsedSec * 6.5) * 0.08;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const stamp = (
      halo: HTMLCanvasElement,
      tx: number,
      ty: number,
      radiusTiles: number,
      alpha: number,
    ) => {
      if (!inView(tx, ty)) return;
      const sx = tx * pxPerTile + offsetX;
      const sy = ty * pxPerTile + offsetY;
      const d = radiusTiles * 2 * pxPerTile;
      ctx.globalAlpha = Math.min(1, alpha * strength);
      ctx.drawImage(halo, Math.round(sx - d * 0.5), Math.round(sy - d * 0.5), Math.round(d), Math.round(d));
    };

    // 1. Central Chaos Gate (cyan glow) & Spawn Pads
    stamp(this.atlas.haloCyan, 16, 15, 3.6, 0.92);
    stamp(this.atlas.haloCyan, 8.5, 9.5, 1.9, 0.55);
    stamp(this.atlas.haloCyan, 16, 11.5, 1.9, 0.55);

    // 2. Town Forge & Tavern warm hearth glow
    stamp(this.atlas.haloWarm, 23, 7.2, 3.0, 0.88 * flicker);
    stamp(this.atlas.haloWarm, 8, 7.2, 2.4, 0.68);

    // 3. Vending Lane Lanterns
    for (const l of VENDING_LANTERNS) {
      stamp(this.atlas.haloWarm, l.x, l.y, 2.1, 0.62 * flicker);
    }

    // 4. Active South Gate & Frontier Outpost Campfires
    for (const cf of STATIC_CAMPFIRES) {
      stamp(this.atlas.haloWarm, cf.x, cf.y, 2.5, 0.85 * flicker);
    }
    for (const op of world.outposts) {
      stamp(this.atlas.haloWarm, op.centerX + 0.5, op.centerY + 0.5, 3.0, 0.85 * flicker);
    }

    // 5. Water Temple sunken cyan core
    for (const lm of world.chunks.landmarks) {
      if (lm.kind === 'water_temple') {
        stamp(this.atlas.haloCyan, lm.centerX + 0.5, lm.centerY + 0.5, 3.8, 0.85);
      }
    }

    // Keep unused camera param clean for future LOD halo scaling
    void camera;
    ctx.restore();
  }

  private detectViewportWeather(world: WorldState, camera: Camera): WeatherMode {
    const cx = Math.floor(camera.x / CHUNK_SIZE);
    const cy = Math.floor(camera.y / CHUNK_SIZE);
    const centerTile = world.chunks.getTileAt(camera.x, camera.y);
    const chunk = world.chunks.getChunk(cx, cy);

    if (
      chunk?.biome === 'snow' ||
      centerTile === TileType.Snow ||
      centerTile === TileType.FrostedPine ||
      centerTile === TileType.FrozenKeepFloor
    ) {
      return 'snow';
    }

    if (
      chunk?.biome === 'rainforest' ||
      centerTile === TileType.RainforestFloor ||
      centerTile === TileType.JungleCanopy ||
      centerTile === TileType.ZigguratStone
    ) {
      return 'rain';
    }

    // Near Town Forge hearth or volcanic uplifted ocean/island edges -> rising embers
    if (
      (cx === 0 && cy === 0 && Math.hypot(camera.x - 23, camera.y - 7) < 4.5 && camera.zoom >= 2.2) ||
      (chunk?.biome === 'island' && world.biomeEvolutionShifts > 0)
    ) {
      return 'embers';
    }

    // Periodic passing storm front over wilderness fields (every ~5 minutes for 55s)
    if (!(cx === 0 && cy === 0) && world.simTime % 300 > 245) {
      return 'rain';
    }

    return 'clear';
  }

  private resetParticlePool(w: number, h: number, mode: WeatherMode): void {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.px[i] = Math.random() * w;
      this.py[i] = Math.random() * h;
      if (mode === 'snow') {
        this.vx[i] = -10 + Math.random() * 20;
        this.vy[i] = 16 + Math.random() * 24;
        this.size[i] = i % 3 === 0 ? 2 : 1;
      } else if (mode === 'rain') {
        this.vx[i] = -95 - Math.random() * 45;
        this.vy[i] = 280 + Math.random() * 140;
        this.size[i] = 4;
      } else if (mode === 'embers') {
        this.vx[i] = -14 + Math.random() * 28;
        this.vy[i] = -(22 + Math.random() * 38);
        this.size[i] = 1;
      } else {
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.size[i] = 1;
      }
    }
  }

  private updateAndDrawWeather(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    mode: WeatherMode,
  ): void {
    ctx.save();

    if (mode === 'snow') {
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        if (this.py[i] > h) {
          this.py[i] = -2;
          this.px[i] = Math.random() * w;
        }
        if (this.px[i] < 0) this.px[i] += w;
        else if (this.px[i] > w) this.px[i] -= w;

        const sz = this.size[i];
        ctx.fillStyle = sz === 2 ? 'rgba(255, 255, 255, 0.85)' : 'rgba(234, 240, 250, 0.72)';
        ctx.fillRect(Math.round(this.px[i]), Math.round(this.py[i]), sz, sz);
      }
    } else if (mode === 'rain') {
      ctx.strokeStyle = 'rgba(110, 195, 255, 0.58)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        if (this.py[i] > h || this.px[i] < -6) {
          this.py[i] = -6;
          this.px[i] = Math.random() * (w + 120);
        }
        const x = Math.round(this.px[i]);
        const y = Math.round(this.py[i]);
        ctx.moveTo(x, y);
        ctx.lineTo(x - 1, y + 4);
      }
      ctx.stroke();
    } else if (mode === 'embers') {
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        if (this.py[i] < -4) {
          this.py[i] = h + 2;
          this.px[i] = Math.random() * w;
        }
        if (this.px[i] < 0) this.px[i] += w;
        else if (this.px[i] > w) this.px[i] -= w;

        ctx.fillStyle =
          i % 3 === 0 ? '#fff08a' : i % 2 === 0 ? '#e87a35' : '#ff6b7a';
        ctx.fillRect(Math.round(this.px[i]), Math.round(this.py[i]), 1, 1);
      }
    }

    ctx.restore();
  }
}
