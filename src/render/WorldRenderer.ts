import { CHUNK_SIZE, TILE_SIZE, TileType, type Building } from '../types/world';
import type { Agent, Monster } from '../types/agent';
import type {
  BossTombstone,
  FrontierAnomaly,
  MvpBoss,
  RetiredLegend,
} from '../types/endgame';
import type { GuildBanner } from '../types/expansion';
import type { WorldState } from '../sim/WorldState';
import { AtmosphereRenderer, STATIC_CAMPFIRES } from './AtmosphereRenderer';
import type { Camera } from './Camera';
import type { SpriteAtlas } from './SpriteAtlas';

type DepthDrawable =
  | { kind: 'building'; sortY: number; building: Building }
  | { kind: 'monster'; sortY: number; monster: Monster }
  | { kind: 'boss'; sortY: number; boss: MvpBoss }
  | { kind: 'tombstone'; sortY: number; tombstone: BossTombstone }
  | { kind: 'legend'; sortY: number; legend: RetiredLegend }
  | { kind: 'banner'; sortY: number; banner: GuildBanner }
  | { kind: 'campfire'; sortY: number; x: number; y: number }
  | { kind: 'anomaly'; sortY: number; anomaly: FrontierAnomaly }
  | { kind: 'agent'; sortY: number; agent: Agent }
  | { kind: 'pet'; sortY: number; agent: Agent };

/**
 * 60 FPS strictly viewport-culled Canvas 2D renderer with Zoom-Level Detail (LOD),
 * Day/Night AtmosphereRenderer lighting & weather, Guild Territory Banners,
 * crimson Outlaw nameplates, 24x24 MVP Bosses, Tombstones, and Frontier Anomalies.
 */
export class WorldRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly atlas: SpriteAtlas;
  readonly atmosphere: AtmosphereRenderer;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, atlas: SpriteAtlas) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Failed to obtain 2D context for WorldRenderer');
    }
    this.ctx = ctx;
    this.atlas = atlas;
    this.atmosphere = new AtmosphereRenderer(atlas);
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width: number, height: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.floor(width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(height * this.dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.imageSmoothingEnabled = false;
  }

  render(world: WorldState, camera: Camera, dt: number, elapsedSec: number): void {
    const ctx = this.ctx;
    const w = camera.viewportWidth;
    const h = camera.viewportHeight;
    const pxPerTile = TILE_SIZE * camera.zoom;
    const lod = camera.getLodMode();

    const bounds = camera.getVisibleTileBounds(2);
    world.viewportBounds = bounds;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = '#0d101b';
    ctx.fillRect(0, 0, w, h);

    const offsetX = w * 0.5 - camera.x * pxPerTile;
    const offsetY = h * 0.5 - camera.y * pxPerTile;
    const animFrame: 0 | 1 = Math.floor(elapsedSec * 2.2) % 2 === 0 ? 0 : 1;

    // 1. STRICTLY CULLED TERRAIN TILE PASS
    const grassRect = this.atlas.get('tile:grass');
    const sandRect = this.atlas.get('tile:sand');
    const snowRect = this.atlas.get('tile:snow');
    const rainforestRect = this.atlas.get('tile:rainforest_floor');
    const plazaAccentRect = this.atlas.get('tile:plaza_accent');

    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      const sy = Math.floor(ty * pxPerTile + offsetY);
      const nextSy = Math.floor((ty + 1) * pxPerTile + offsetY);
      const drawH = nextSy - sy;

      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const sx = Math.floor(tx * pxPerTile + offsetX);
        const nextSx = Math.floor((tx + 1) * pxPerTile + offsetX);
        const drawW = nextSx - sx;

        const tile = world.chunks.getTileAt(tx, ty);

        if (
          tile === TileType.Tree ||
          tile === TileType.Sapling ||
          tile === TileType.Ruins
        ) {
          this.atlas.drawSprite(ctx, grassRect, sx, sy, drawW, drawH);
        } else if (tile === TileType.PalmTree) {
          this.atlas.drawSprite(ctx, sandRect, sx, sy, drawW, drawH);
        } else if (tile === TileType.FrostedPine) {
          this.atlas.drawSprite(ctx, snowRect, sx, sy, drawW, drawH);
        } else if (tile === TileType.JungleCanopy || tile === TileType.ExoticHerb) {
          this.atlas.drawSprite(ctx, rainforestRect, sx, sy, drawW, drawH);
        } else if (tile === TileType.ChaosGate) {
          this.atlas.drawSprite(ctx, plazaAccentRect, sx, sy, drawW, drawH);
        }

        const spriteKey = this.tileSpriteKey(tile, animFrame);
        const rect = this.atlas.get(spriteKey);
        this.atlas.drawSprite(ctx, rect, sx, sy, drawW, drawH);
      }
    }

    // Flickering Tile frontier anomalies (rapid cyan/magenta noise + invalid frame cycling)
    for (const an of world.anomalies) {
      if (an.kind !== 'flickering_tile') continue;
      const tx = Math.floor(an.x);
      const ty = Math.floor(an.y);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      const sx = Math.floor(tx * pxPerTile + offsetX);
      const sy = Math.floor(ty * pxPerTile + offsetY);
      const dw = Math.ceil(pxPerTile);
      const phase = Math.floor(elapsedSec * 14) % 4;
      const key =
        phase === 0
          ? 'tile:glitch'
          : phase === 1
            ? 'prop:glitch_alt'
            : phase === 2
              ? 'tile:chaos_gate_1'
              : 'tile:glitch';
      this.atlas.drawSprite(ctx, this.atlas.get(key), sx, sy, dw, dw);
    }

    // Pulsing Chaos Gate aura
    if (bounds.minX <= 19 && bounds.maxX >= 13 && bounds.minY <= 18 && bounds.maxY >= 12) {
      this.renderChaosGateAura(ctx, world, offsetX, offsetY, pxPerTile, elapsedSec);
    }

    // Active Plaza Wedding ceremony ground aura
    if (world.activeWedding) {
      this.renderWeddingAura(ctx, world, offsetX, offsetY, pxPerTile, elapsedSec);
    }

    // 2. DEPTH-SORTED ENTITIES
    const drawables: DepthDrawable[] = [];

    const minCx = Math.floor(bounds.minX / CHUNK_SIZE);
    const maxCx = Math.floor(bounds.maxX / CHUNK_SIZE);
    const minCy = Math.floor(bounds.minY / CHUNK_SIZE);
    const maxCy = Math.floor(bounds.maxY / CHUNK_SIZE);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = world.chunks.getChunk(cx, cy);
        if (!chunk) continue;
        for (const b of chunk.buildings) {
          if (
            b.tileX + b.widthTiles >= bounds.minX &&
            b.tileX <= bounds.maxX &&
            b.tileY + b.heightTiles >= bounds.minY &&
            b.tileY <= bounds.maxY
          ) {
            drawables.push({
              kind: 'building',
              sortY: b.tileY + b.heightTiles - 0.15,
              building: b,
            });
          }
        }
      }
    }

    // Retired Legend statues in Root Town
    for (const legend of world.retiredLegends) {
      if (
        legend.tileX >= bounds.minX &&
        legend.tileX <= bounds.maxX &&
        legend.tileY >= bounds.minY &&
        legend.tileY <= bounds.maxY
      ) {
        drawables.push({ kind: 'legend', sortY: legend.tileY + 0.5, legend });
      }
    }

    // Frontier Guild Territory Banners
    for (const banner of world.guildBanners) {
      if (
        banner.tileX >= bounds.minX &&
        banner.tileX <= bounds.maxX &&
        banner.tileY >= bounds.minY &&
        banner.tileY <= bounds.maxY
      ) {
        drawables.push({ kind: 'banner', sortY: banner.tileY + 0.5, banner });
      }
    }

    // Active Campfires (South Gate Lawn + Frontier Outposts)
    for (const cf of STATIC_CAMPFIRES) {
      if (cf.x >= bounds.minX && cf.x <= bounds.maxX && cf.y >= bounds.minY && cf.y <= bounds.maxY) {
        drawables.push({ kind: 'campfire', sortY: cf.y, x: cf.x, y: cf.y });
      }
    }
    for (const op of world.outposts) {
      if (op.centerX >= bounds.minX && op.centerX <= bounds.maxX && op.centerY >= bounds.minY && op.centerY <= bounds.maxY) {
        drawables.push({ kind: 'campfire', sortY: op.centerY + 0.5, x: op.centerX + 0.5, y: op.centerY + 0.5 });
      }
    }

    // Clickable 16x16 MVP Boss Tombstones
    for (const tomb of world.tombstones) {
      if (
        tomb.x >= bounds.minX &&
        tomb.x <= bounds.maxX &&
        tomb.y >= bounds.minY &&
        tomb.y <= bounds.maxY
      ) {
        drawables.push({ kind: 'tombstone', sortY: tomb.y, tombstone: tomb });
      }
    }

    // Spatial Frontier Anomalies (Hooded Wanderer, Ghost Party, Echo Shrine)
    for (const an of world.anomalies) {
      if (an.kind === 'flickering_tile') continue;
      if (
        an.x >= bounds.minX - 2 &&
        an.x <= bounds.maxX + 2 &&
        an.y >= bounds.minY - 2 &&
        an.y <= bounds.maxY + 2
      ) {
        drawables.push({ kind: 'anomaly', sortY: an.y, anomaly: an });
      }
    }

    // Active 24x24 MVP Field Boss
    if (world.activeMvpBoss && world.activeMvpBoss.alive) {
      const boss = world.activeMvpBoss;
      if (
        boss.x >= bounds.minX - 2 &&
        boss.x <= bounds.maxX + 2 &&
        boss.y >= bounds.minY - 2 &&
        boss.y <= bounds.maxY + 2
      ) {
        drawables.push({ kind: 'boss', sortY: boss.y, boss });
      }
    }

    for (let i = 0; i < world.monsters.length; i++) {
      const m = world.monsters[i];
      if (!m.alive) continue;
      if (m.x < bounds.minX || m.x > bounds.maxX || m.y < bounds.minY || m.y > bounds.maxY) {
        continue;
      }
      drawables.push({ kind: 'monster', sortY: m.y, monster: m });
    }

    for (let i = 0; i < world.agents.length; i++) {
      const a = world.agents[i];
      if (!a.online || a.activity === 'offline' || a.activity === 'in_dungeon') continue;
      if (a.x < bounds.minX || a.x > bounds.maxX || a.y < bounds.minY || a.y > bounds.maxY) {
        continue;
      }
      drawables.push({ kind: 'agent', sortY: a.y, agent: a });
      if (a.pet && lod !== 'far') {
        drawables.push({ kind: 'pet', sortY: a.pet.y, agent: a });
      }
    }

    drawables.sort((a, b) => a.sortY - b.sortY);

    // 3. RENDER DEPTH-SORTED ENTITIES
    for (let i = 0; i < drawables.length; i++) {
      const item = drawables[i];
      if (item.kind === 'building') {
        this.renderBuilding(ctx, item.building, offsetX, offsetY, pxPerTile);
      } else if (item.kind === 'legend') {
        this.renderLegendStatue(ctx, item.legend, item.legend.id === world.selectedLegendId, offsetX, offsetY, pxPerTile, lod);
      } else if (item.kind === 'banner') {
        this.renderGuildBanner(ctx, item.banner, offsetX, offsetY, pxPerTile, elapsedSec, lod);
      } else if (item.kind === 'campfire') {
        const sx = item.x * pxPerTile + offsetX;
        const sy = item.y * pxPerTile + offsetY;
        this.atlas.drawSprite(ctx, this.atlas.get('prop:campfire'), sx - pxPerTile * 0.5, sy - pxPerTile * 0.5, pxPerTile, pxPerTile);
      } else if (item.kind === 'tombstone') {
        this.renderTombstone(
          ctx,
          item.tombstone,
          item.tombstone.id === world.selectedTombstoneId,
          offsetX,
          offsetY,
          pxPerTile,
          lod,
        );
      } else if (item.kind === 'anomaly') {
        this.renderAnomaly(ctx, item.anomaly, offsetX, offsetY, pxPerTile, elapsedSec);
      } else if (item.kind === 'boss') {
        this.renderMvpBoss(ctx, item.boss, offsetX, offsetY, pxPerTile, elapsedSec, lod);
      } else if (item.kind === 'monster') {
        this.renderMonster(ctx, item.monster, offsetX, offsetY, pxPerTile, elapsedSec, lod);
      } else if (item.kind === 'pet') {
        this.renderPet(ctx, item.agent, offsetX, offsetY, pxPerTile, elapsedSec);
      } else {
        this.renderAgent(
          ctx,
          world,
          item.agent,
          item.agent.id === world.selectedAgentId,
          offsetX,
          offsetY,
          pxPerTile,
          elapsedSec,
          lod,
        );
      }
    }

    // 4. EXPANSION 1.1: DAY/NIGHT LIGHTING, ADDITIVE HALOS & BIOME WEATHER PARTICLES
    this.atmosphere.render(ctx, world, camera, dt, elapsedSec);

    // 5. OVERLAY PASS (Signboards, Loot Beams, Light Beams, Speech Bubbles, Damage Numbers)
    if (lod !== 'far') {
      this.renderVendingSignboards(ctx, world, offsetX, offsetY, pxPerTile, lod);
      this.renderLootBeams(ctx, world, offsetX, offsetY, pxPerTile, elapsedSec, lod);
    }
    this.renderLightBeams(ctx, world, offsetX, offsetY, pxPerTile);
    if (lod !== 'far') {
      this.renderFloatingNumbers(ctx, world, offsetX, offsetY, pxPerTile, camera.zoom);
      this.renderSpeechBubbles(ctx, world, offsetX, offsetY, pxPerTile);
    }

    if (world.eventHighlight) {
      this.renderEventHighlight(ctx, world, offsetX, offsetY, pxPerTile, elapsedSec);
    }

    // 5. FAR-ZOOM MACRO OVERLAY (Zone Labels, Outposts, Guild Banner, MVP Boss Hotspot)
    if (lod === 'far') {
      this.renderMacroOverlay(ctx, world, offsetX, offsetY, pxPerTile, elapsedSec);
    }

    ctx.restore();
  }

  private tileSpriteKey(tile: TileType, animFrame: 0 | 1): string {
    switch (tile) {
      case TileType.Grass: return 'tile:grass';
      case TileType.GrassAlt: return 'tile:grass_alt';
      case TileType.Flowers: return 'tile:flowers';
      case TileType.DirtPath: return 'tile:dirt';
      case TileType.Cobble: return 'tile:cobble';
      case TileType.Plaza: return 'tile:plaza';
      case TileType.PlazaAccent: return 'tile:plaza_accent';
      case TileType.Water: return animFrame === 0 ? 'tile:water_0' : 'tile:water_1';
      case TileType.Tree: return 'tile:tree';
      case TileType.Sapling: return 'tile:sapling';
      case TileType.Ruins: return 'tile:ruins';
      case TileType.ChaosGate: return animFrame === 0 ? 'tile:chaos_gate_0' : 'tile:chaos_gate_1';
      case TileType.VendingTile: return 'tile:vending_tile';
      case TileType.SpawnPad: return 'tile:spawn_pad';
      case TileType.Bridge: return 'tile:bridge';
      case TileType.Wall: return 'tile:wall';
      case TileType.Glitch: return 'tile:glitch';
      case TileType.DeepOcean: return animFrame === 0 ? 'tile:deep_ocean_0' : 'tile:deep_ocean_1';
      case TileType.CoastalShoal: return animFrame === 0 ? 'tile:coastal_shoal_0' : 'tile:coastal_shoal_1';
      case TileType.Sand: return 'tile:sand';
      case TileType.PalmTree: return 'tile:palm_tree';
      case TileType.Snow: return 'tile:snow';
      case TileType.FrostedPine: return 'tile:frosted_pine';
      case TileType.RainforestFloor: return 'tile:rainforest_floor';
      case TileType.JungleCanopy: return 'tile:jungle_canopy';
      case TileType.ExoticHerb: return 'tile:exotic_herb';
      case TileType.Dock: return 'tile:dock';
      case TileType.WaterTempleFloor: return 'tile:water_temple_floor';
      case TileType.ZigguratStone: return 'tile:ziggurat_stone';
      case TileType.FrozenKeepFloor: return 'tile:frozen_keep_floor';
      default: return 'tile:grass';
    }
  }

  private renderChaosGateAura(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
  ): void {
    const cx = 16 * pxPerTile + offsetX;
    const cy = 15 * pxPerTile + offsetY;
    const pulse = (elapsedSec * 0.65) % 1;
    const radius = pxPerTile * (0.9 + pulse * 1.45);
    ctx.save();
    ctx.strokeStyle = `rgba(56, 217, 245, ${(1 - pulse) * 0.45})`;
    ctx.lineWidth = Math.max(1, pxPerTile * 0.08);
    ctx.strokeRect(
      Math.round(cx - radius),
      Math.round(cy - radius),
      Math.round(radius * 2),
      Math.round(radius * 2),
    );

    // Subtle active dungeon count tag right over the Chaos Gate when parties are inside
    const running = world.activeDungeons.filter((d) => d.state === 'running');
    if (running.length > 0 && pxPerTile >= 26) {
      const label = `GATE ACTIVE (${running.length}/3)`;
      ctx.font = 'bold 9px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(13, 17, 29, 0.84)';
      ctx.fillRect(Math.round(cx - tw * 0.5 - 4), Math.round(cy - pxPerTile * 1.15 - 12), Math.round(tw + 8), 12);
      ctx.fillStyle = '#38d9f5';
      ctx.fillText(label, Math.round(cx), Math.round(cy - pxPerTile * 1.15 - 2));
    }
    ctx.restore();
  }

  private renderWeddingAura(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
  ): void {
    const wed = world.activeWedding;
    if (!wed) return;
    const cx = wed.tileX * pxPerTile + offsetX;
    const cy = wed.tileY * pxPerTile + offsetY;
    const pulse = 0.55 + Math.sin(elapsedSec * 5) * 0.3;
    const rx = pxPerTile * 1.9;
    const ry = pxPerTile * 1.3;
    ctx.save();
    ctx.fillStyle = `rgba(255, 184, 222, ${pulse * 0.22})`;
    ctx.fillRect(Math.round(cx - rx), Math.round(cy - ry), Math.round(rx * 2), Math.round(ry * 2));
    ctx.strokeStyle = `rgba(255, 184, 222, ${pulse})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(Math.round(cx - rx), Math.round(cy - ry), Math.round(rx * 2), Math.round(ry * 2));
    ctx.restore();
  }

  private renderBuilding(
    ctx: CanvasRenderingContext2D,
    b: Building,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
  ): void {
    const sx = Math.round(b.tileX * pxPerTile + offsetX);
    const sy = Math.round(b.tileY * pxPerTile + offsetY);
    const sw = Math.round(b.widthTiles * pxPerTile);
    const sh = Math.round(b.heightTiles * pxPerTile);
    const rect = this.atlas.getBuildingSprite(b.kind);
    this.atlas.drawSprite(ctx, rect, sx, sy, sw, sh);
  }

  private renderLegendStatue(
    ctx: CanvasRenderingContext2D,
    legend: RetiredLegend,
    isSelected: boolean,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const sx = (legend.tileX + 0.5) * pxPerTile + offsetX;
    const sy = (legend.tileY + 0.5) * pxPerTile + offsetY;
    const size = pxPerTile;

    ctx.fillStyle = isSelected ? 'rgba(255, 240, 138, 0.36)' : 'rgba(245, 194, 66, 0.22)';
    ctx.fillRect(Math.round(sx - size * 0.48), Math.round(sy - size * 0.48), Math.round(size * 0.96), Math.round(size * 0.96));
    if (isSelected) {
      ctx.strokeStyle = '#fff08a';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(sx - size * 0.54), Math.round(sy - size * 0.54), Math.round(size * 1.08), Math.round(size * 1.08));
    }

    const rect = this.atlas.get('prop:legend_statue');
    this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.6, size, size);

    if (lod === 'close') {
      const label = legend.mountedRelicId ? `★ ${legend.handle} ◆` : `★ ${legend.handle}`;
      ctx.font = 'bold 9px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(22, 18, 12, 0.88)';
      ctx.fillRect(Math.round(sx - tw * 0.5 - 3), Math.round(sy + size * 0.42), Math.round(tw + 6), 12);
      ctx.fillStyle = '#fff08a';
      ctx.fillText(label, Math.round(sx), Math.round(sy + size * 0.44));
    }
  }

  private renderGuildBanner(
    ctx: CanvasRenderingContext2D,
    banner: GuildBanner,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const sx = (banner.tileX + 0.5) * pxPerTile + offsetX;
    const sy = (banner.tileY + 0.5) * pxPerTile + offsetY;
    const size = pxPerTile;

    if (banner.skirmish) {
      const pulse = 0.5 + Math.sin(elapsedSec * 9) * 0.4;
      ctx.strokeStyle = `rgba(255, 59, 48, ${pulse})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(sx - size * 0.9), Math.round(sy - size * 0.9), Math.round(size * 1.8), Math.round(size * 1.8));
    }

    this.atlas.drawSprite(ctx, this.atlas.get('prop:guild_banner'), sx - size * 0.5, sy - size * 0.6, size, size);

    if (lod !== 'far') {
      const label = banner.skirmish
        ? `⚔ <${banner.guildName}> vs <${banner.skirmish.challengerGuild}>`
        : `⚑ <${banner.guildName}> (+10%)`;
      ctx.font = 'bold 9px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(13, 17, 29, 0.88)';
      ctx.fillRect(Math.round(sx - tw * 0.5 - 4), Math.round(sy - size * 0.72 - 12), Math.round(tw + 8), 12);
      ctx.fillStyle = banner.skirmish ? '#ff6b7a' : banner.color;
      ctx.fillText(label, Math.round(sx), Math.round(sy - size * 0.72 - 1));
    }
  }

  private renderTombstone(
    ctx: CanvasRenderingContext2D,
    tomb: BossTombstone,
    isSelected: boolean,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const sx = tomb.x * pxPerTile + offsetX;
    const sy = tomb.y * pxPerTile + offsetY;
    const size = pxPerTile;

    if (isSelected) {
      ctx.strokeStyle = '#f5c242';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(sx - size * 0.55), Math.round(sy - size * 0.55), Math.round(size * 1.1), Math.round(size * 1.1));
    }

    const rect = this.atlas.get('prop:tombstone');
    this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.55, size, size);

    if (lod === 'close') {
      const label = `† ${tomb.bossName}`;
      ctx.font = 'bold 9px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(13, 16, 27, 0.85)';
      ctx.fillRect(Math.round(sx - tw * 0.5 - 3), Math.round(sy + size * 0.46), Math.round(tw + 6), 12);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(label, Math.round(sx), Math.round(sy + size * 0.48));
    }
  }

  /**
   * Renders distinct 24x24 MVP Field Bosses with pulsing boss aura and HP bar.
   */
  private renderMvpBoss(
    ctx: CanvasRenderingContext2D,
    boss: MvpBoss,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const sx = (boss.x + boss.bumpOffsetX) * pxPerTile + offsetX;
    const sy = (boss.y + boss.bumpOffsetY) * pxPerTile + offsetY;
    const size = pxPerTile * 1.5; // Genuine 24x24 pixel scale (1.5 tiles)

    // Pulsing MVP Boss aura ring
    const pulse = (elapsedSec * 1.1) % 1;
    const auraR = size * (0.55 + pulse * 0.45);
    ctx.save();
    ctx.strokeStyle = `rgba(245, 194, 66, ${(1 - pulse) * 0.7})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(
      Math.round(sx - auraR),
      Math.round(sy - auraR * 0.85),
      Math.round(auraR * 2),
      Math.round(auraR * 1.7),
    );
    ctx.fillStyle = 'rgba(12, 16, 28, 0.48)';
    ctx.fillRect(
      Math.round(sx - size * 0.36),
      Math.round(sy + size * 0.3),
      Math.round(size * 0.72),
      Math.round(size * 0.16),
    );

    const bob = Math.sin(boss.walkPhase) * 1.5;
    const rect = this.atlas.getBossSprite(boss.bossId, boss.facing);
    this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.58 + bob, size, size);

    if (boss.hitFlash > 0.1) {
      ctx.fillStyle = `rgba(255, 255, 255, ${boss.hitFlash * 0.5})`;
      ctx.fillRect(Math.round(sx - size * 0.38), Math.round(sy - size * 0.45), Math.round(size * 0.76), Math.round(size * 0.72));
    }

    // MVP HP bar & Boss nameplate
    if (lod !== 'far') {
      const barW = Math.max(46, Math.round(size * 1.1));
      const barH = 5;
      const bx = Math.round(sx - barW * 0.5);
      const by = Math.round(sy - size * 0.72);
      ctx.fillStyle = '#141524';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = '#d93b4f';
      ctx.fillRect(bx, by, Math.round(barW * Math.max(0, boss.hp / boss.maxHp)), barH);

      ctx.font = 'bold 10px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const title = `★ MVP Lv.${boss.level} ${boss.name}`;
      const tw = ctx.measureText(title).width;
      ctx.fillStyle = 'rgba(24, 12, 18, 0.9)';
      ctx.fillRect(Math.round(sx - tw * 0.5 - 4), by - 15, Math.round(tw + 8), 13);
      ctx.fillStyle = '#fff08a';
      ctx.fillText(title, Math.round(sx), by - 3);
    }

    ctx.restore();
  }

  /**
   * Renders silent outer-frontier .hack// anomalies (Hooded Wanderer, Ghost Party, Echo Shrine).
   */
  private renderAnomaly(
    ctx: CanvasRenderingContext2D,
    an: FrontierAnomaly,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
  ): void {
    const sx = an.x * pxPerTile + offsetX;
    const sy = an.y * pxPerTile + offsetY;
    const size = pxPerTile;

    ctx.save();

    if (an.kind === 'hooded_wanderer') {
      if (an.dissolving !== undefined) {
        // Static pixel scatter dissolve
        const remain = Math.max(0, 1 - an.dissolving);
        ctx.globalAlpha = remain;
        for (let p = 0; p < 16; p++) {
          const ox = Math.sin(p * 12.7 + elapsedSec * 25) * size * (0.2 + an.dissolving * 0.9);
          const oy = Math.cos(p * 9.3 + elapsedSec * 21) * size * (0.2 + an.dissolving * 0.9);
          ctx.fillStyle = p % 2 === 0 ? '#38d9f5' : '#9869ff';
          ctx.fillRect(Math.round(sx + ox), Math.round(sy + oy - size * 0.2), 3, 3);
        }
      } else {
        const rect = this.atlas.get('prop:hooded_wanderer');
        const jitterX = Math.sin(elapsedSec * 37) > 0.96 ? 1.5 : 0;
        this.atlas.drawSprite(ctx, rect, sx - size * 0.5 + jitterX, sy - size * 0.62, size, size);
      }
    } else if (an.kind === 'echo_shrine') {
      const pulse = (elapsedSec * 0.5) % 1;
      const r = size * (0.55 + pulse * 1.35);
      ctx.strokeStyle = `rgba(152, 105, 255, ${(1 - pulse) * 0.55})`;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(Math.round(sx - r), Math.round(sy - r), Math.round(r * 2), Math.round(r * 2));
      const rect = this.atlas.get('prop:echo_shrine');
      this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.62, size, size);
    } else if (an.kind === 'ghost_party' && an.ghostOffsets) {
      const timeLeft = Math.max(0, an.expiresAt - (an.spawnedAt + (elapsedSec % 45)));
      const fade = Math.min(1, timeLeft / 4);
      const classes = ['Knight', 'Mage', 'Acolyte'] as const;
      ctx.globalAlpha = 0.44 * Math.max(0.25, fade);
      for (let i = 0; i < an.ghostOffsets.length; i++) {
        const g = an.ghostOffsets[i];
        const lunge = Math.sin(elapsedSec * 4.5 + g.phase) * 0.22;
        const gx = (an.x + g.dx - g.dx * lunge) * pxPerTile + offsetX;
        const gy = (an.y + g.dy - g.dy * lunge) * pxPerTile + offsetY;
        const pose = Math.floor(elapsedSec * 4 + i) % 2 === 0 ? 'walk0' : 'walk1';
        const facing: -1 | 1 = g.dx > 0 ? -1 : 1;
        const rect = this.atlas.getClassSprite(classes[i % 3], 0, pose, facing);
        this.atlas.drawSprite(ctx, rect, gx - size * 0.5, gy - size * 0.62, size, size);
        // Monochrome cyan spectral veil
        ctx.fillStyle = 'rgba(56, 217, 245, 0.35)';
        ctx.fillRect(Math.round(gx - size * 0.35), Math.round(gy - size * 0.55), Math.round(size * 0.7), Math.round(size * 0.8));
      }
    }

    ctx.restore();
  }

  private renderMonster(
    ctx: CanvasRenderingContext2D,
    m: Monster,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const sx = (m.x + m.bumpOffsetX) * pxPerTile + offsetX;
    const sy = (m.y + m.bumpOffsetY) * pxPerTile + offsetY;
    const size = pxPerTile;

    ctx.fillStyle = 'rgba(12, 16, 28, 0.38)';
    ctx.fillRect(
      Math.round(sx - size * 0.28),
      Math.round(sy + size * 0.26),
      Math.round(size * 0.56),
      Math.round(size * 0.16),
    );

    const frame: 0 | 1 = Math.floor(m.walkPhase + elapsedSec * 2.5) % 2 === 0 ? 0 : 1;
    const rect = this.atlas.getMonsterSprite(m.kind, frame, m.facing);
    this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.55, size, size);

    if (m.hitFlash > 0.1) {
      ctx.fillStyle = `rgba(255, 255, 255, ${m.hitFlash * 0.55})`;
      ctx.fillRect(
        Math.round(sx - size * 0.35),
        Math.round(sy - size * 0.4),
        Math.round(size * 0.7),
        Math.round(size * 0.65),
      );
    }

    if (m.hp < m.maxHp && lod !== 'far') {
      const barW = Math.round(size * 0.78);
      const barH = Math.max(2, Math.round(size * 0.1));
      const bx = Math.round(sx - barW * 0.5);
      const by = Math.round(sy - size * 0.68);
      ctx.fillStyle = '#141524';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = '#d93b4f';
      ctx.fillRect(bx, by, Math.round(barW * (m.hp / m.maxHp)), barH);
    }
  }

  private renderPet(
    ctx: CanvasRenderingContext2D,
    a: Agent,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
  ): void {
    if (!a.pet) return;
    const bob = Math.sin(elapsedSec * 5 + a.tintIndex) * pxPerTile * 0.05;
    const sx = a.pet.x * pxPerTile + offsetX;
    const sy = a.pet.y * pxPerTile + offsetY + bob;
    const size = pxPerTile * 0.55;
    const rect = this.atlas.get(`pet:${a.pet.stage}`);
    this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.5, size, size);
  }

  private renderAgent(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    a: Agent,
    isSelected: boolean,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const sx = (a.x + a.bumpOffsetX) * pxPerTile + offsetX;
    const sy = (a.y + a.bumpOffsetY) * pxPerTile + offsetY;
    const size = pxPerTile;

    // Echo Shrine temporary violet aura
    if (a.echoAuraTimer > 0) {
      ctx.strokeStyle = 'rgba(152, 105, 255, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        Math.round(sx - size * 0.44),
        Math.round(sy - size * 0.5),
        Math.round(size * 0.88),
        Math.round(size * 0.88),
      );
    }

    if (isSelected) {
      const pulse = 0.65 + Math.sin(elapsedSec * 7) * 0.35;
      const r = size * 0.56;
      const corner = Math.max(4, size * 0.22);
      ctx.strokeStyle = `rgba(56, 217, 245, ${pulse})`;
      ctx.lineWidth = 2;
      const lx = Math.round(sx - r);
      const rx = Math.round(sx + r);
      const ty = Math.round(sy - r);
      const by = Math.round(sy + r * 0.78);
      ctx.beginPath();
      ctx.moveTo(lx, ty + corner); ctx.lineTo(lx, ty); ctx.lineTo(lx + corner, ty);
      ctx.moveTo(rx - corner, ty); ctx.lineTo(rx, ty); ctx.lineTo(rx, ty + corner);
      ctx.moveTo(lx, by - corner); ctx.lineTo(lx, by); ctx.lineTo(lx + corner, by);
      ctx.moveTo(rx - corner, by); ctx.lineTo(rx, by); ctx.lineTo(rx, by - corner);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(12, 16, 28, 0.4)';
    ctx.fillRect(
      Math.round(sx - size * 0.26),
      Math.round(sy + size * 0.28),
      Math.round(size * 0.52),
      Math.round(size * 0.14),
    );

    const pose: 'walk0' | 'walk1' | 'sit' =
      a.activity === 'sitting' || a.activity === 'vending'
        ? 'sit'
        : Math.floor(a.walkPhase) % 2 === 0
          ? 'walk0'
          : 'walk1';

    const rect = a.inBoat
      ? this.atlas.getBoatSprite(a.facing)
      : this.atlas.getClassSprite(a.agentClass, a.tintIndex, pose, a.facing);
    const waveBob = a.inBoat ? Math.sin(elapsedSec * 5 + a.aiBucket) * 1.5 : 0;

    const alpha =
      a.activity === 'logging_in' || a.activity === 'logging_out'
        ? Math.max(0.05, a.beamProgress)
        : 1;
    if (alpha < 1) {
      ctx.save();
      ctx.globalAlpha = alpha;
      this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.62 + waveBob, size, size);
      ctx.restore();
    } else {
      this.atlas.drawSprite(ctx, rect, sx - size * 0.5, sy - size * 0.62 + waveBob, size, size);
    }

    if (a.hitFlash > 0.1) {
      ctx.fillStyle = `rgba(255, 107, 122, ${a.hitFlash * 0.5})`;
      ctx.fillRect(
        Math.round(sx - size * 0.3),
        Math.round(sy - size * 0.5),
        Math.round(size * 0.6),
        Math.round(size * 0.72),
      );
    }

    if ((a.hp < a.maxHp || isSelected) && lod !== 'far') {
      const barW = Math.round(size * 0.72);
      const barH = Math.max(2, Math.round(size * 0.09));
      const bx = Math.round(sx - barW * 0.5);
      const by = Math.round(sy + size * 0.44);
      ctx.fillStyle = '#141524';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = a.hp / a.maxHp < 0.4 ? '#ff6b7a' : '#52a858';
      ctx.fillRect(bx, by, Math.round(barW * (a.hp / a.maxHp)), barH);
    }

    if (a.emote && lod !== 'far') {
      const hasStallSign = world.vendingStalls.has(a.id);
      const eSize = Math.max(12, Math.round(pxPerTile * 0.5));
      const bob = Math.round(Math.sin(elapsedSec * 7 + a.aiBucket) * 2);
      const ex = Math.round(sx - eSize * 0.5);
      const ey = Math.round(sy - size * (hasStallSign ? 1.55 : 1.12) + bob);
      ctx.fillStyle = 'rgba(13, 16, 27, 0.8)';
      ctx.fillRect(ex - 2, ey - 2, eSize + 4, eSize + 4);
      ctx.strokeStyle = 'rgba(166, 246, 255, 0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ex - 2.5, ey - 2.5, eSize + 5, eSize + 5);
      const emoteRect = this.atlas.getEmoteSprite(a.emote);
      this.atlas.drawSprite(ctx, emoteRect, ex, ey, eSize, eSize);
    }

    const isOutlaw = Boolean(a.outlawFlag);
    if (isSelected || isOutlaw || (lod === 'close' && pxPerTile >= 34)) {
      const label = isOutlaw
        ? `☠ ${a.handle} · Lv.${a.level}`
        : isSelected
          ? `${a.handle} · Lv.${a.level}`
          : a.handle;
      ctx.font = 'bold 10px "Courier New", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const tw = ctx.measureText(label).width;
      const lx = Math.round(sx - tw * 0.5 - 3);
      const ly = Math.round(sy + size * 0.54);
      ctx.fillStyle = isOutlaw
        ? 'rgba(54, 10, 12, 0.92)'
        : isSelected
          ? 'rgba(17, 36, 56, 0.92)'
          : 'rgba(13, 16, 27, 0.68)';
      ctx.fillRect(lx, ly, Math.round(tw + 6), 13);
      ctx.fillStyle = isOutlaw ? '#FF3B30' : isSelected ? '#a6f6ff' : '#dce6f7';
      ctx.fillText(label, Math.round(sx), ly + 2);
    }
  }

  private renderVendingSignboards(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    const bounds = world.viewportBounds;
    ctx.save();
    ctx.font = lod === 'close' ? 'bold 9px "Courier New", ui-monospace, monospace' : 'bold 8px "Courier New", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const stall of world.vendingStalls.values()) {
      if (
        stall.tileX < bounds.minX ||
        stall.tileX > bounds.maxX ||
        stall.tileY < bounds.minY ||
        stall.tileY > bounds.maxY
      ) {
        continue;
      }

      const sx = Math.round((stall.tileX + 0.5) * pxPerTile + offsetX);
      const sy = Math.round((stall.tileY + 0.5) * pxPerTile + offsetY - pxPerTile * 0.92);
      const tw = Math.ceil(ctx.measureText(stall.signText).width);
      const boxW = tw + 12;
      const boxH = 15;
      const bx = Math.round(sx - boxW * 0.5);
      const by = Math.round(sy - boxH * 0.5);

      ctx.fillStyle = '#6b402c';
      ctx.fillRect(sx - 1, by + boxH, 2, 5);

      ctx.fillStyle = 'rgba(26, 20, 18, 0.94)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = '#f5c242';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

      ctx.fillStyle = '#fff08a';
      ctx.fillText(stall.signText, sx, sy + 0.5);
    }

    ctx.restore();
  }

  private renderSpeechBubbles(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
  ): void {
    if (world.speechBubbles.length === 0) return;

    ctx.save();
    ctx.font = '10px "Courier New", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < world.speechBubbles.length; i++) {
      const b = world.speechBubbles[i];
      const owner = world.getAgentById(b.agentId);
      if (!owner || !owner.online || owner.activity === 'in_dungeon') continue;

      const fade = Math.min(1, Math.min(b.age * 5, (b.duration - b.age) * 2.5));
      const sx = Math.round(owner.x * pxPerTile + offsetX);
      const hasStall = world.vendingStalls.has(owner.id);
      const sy = Math.round(
        owner.y * pxPerTile + offsetY - pxPerTile * (hasStall ? 1.7 : 1.38),
      );

      const label = `${owner.handle}: ${b.text}`;
      const tw = Math.ceil(ctx.measureText(label).width);
      const padX = 7;
      const boxW = tw + padX * 2;
      const boxH = 18;
      const bx = Math.round(sx - boxW * 0.5);
      const by = Math.round(sy - boxH);

      ctx.globalAlpha = Math.max(0, fade);
      ctx.fillStyle = b.rumor ? 'rgba(20, 14, 38, 0.94)' : 'rgba(13, 17, 29, 0.93)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = b.rumor ? '#9869ff' : '#9ba6c2';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

      ctx.fillStyle = b.rumor ? '#9869ff' : '#9ba6c2';
      ctx.fillRect(sx - 2, by + boxH, 4, 2);
      ctx.fillRect(sx - 1, by + boxH + 2, 2, 2);

      ctx.fillStyle = b.rumor ? '#d6c2ff' : '#eaf0fa';
      ctx.fillText(label, sx, by + boxH * 0.5 + 0.5);
    }

    ctx.restore();
  }

  private renderEventHighlight(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
  ): void {
    const hl = world.eventHighlight;
    if (!hl) return;

    const sx = Math.round(hl.x * pxPerTile + offsetX);
    const sy = Math.round(hl.y * pxPerTile + offsetY);
    const remaining = Math.max(0, 1 - hl.age / hl.duration);
    const pulse = (elapsedSec * 2.2) % 1;
    const outerR = Math.round(pxPerTile * (0.7 + pulse * 1.6));
    const innerR = Math.round(pxPerTile * 0.65);

    ctx.save();
    ctx.globalAlpha = Math.min(1, remaining * 2.2);

    ctx.strokeStyle = hl.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx - outerR, sy - outerR, outerR * 2, outerR * 2);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx - innerR, sy - innerR, innerR * 2, innerR * 2);

    ctx.font = 'bold 10px "Courier New", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const text = `◆ ${hl.label}`;
    const tw = Math.ceil(ctx.measureText(text).width);
    const bx = Math.round(sx - tw * 0.5 - 6);
    const by = Math.round(sy - innerR - 22);
    ctx.fillStyle = 'rgba(13, 17, 29, 0.94)';
    ctx.fillRect(bx, by, tw + 12, 16);
    ctx.strokeStyle = hl.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, tw + 11, 15);
    ctx.fillStyle = hl.color;
    ctx.fillText(text, sx, by + 13);

    ctx.restore();
  }

  private renderLootBeams(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
    lod: 'close' | 'mid' | 'far',
  ): void {
    for (let i = 0; i < world.lootBeams.length; i++) {
      const b = world.lootBeams[i];
      const sx = b.x * pxPerTile + offsetX;
      const sy = b.y * pxPerTile + offsetY;
      const fade = Math.min(1, (b.duration - b.age) / 0.8);
      const beamH = pxPerTile * (b.rarity === 'epic' ? 3.1 : b.rarity === 'rare' ? 2.1 : 1.4);
      const beamW = Math.max(2, pxPerTile * (b.rarity === 'epic' ? 0.22 : b.rarity === 'common' ? 0.1 : 0.16));

      ctx.save();
      ctx.globalAlpha = fade * (0.65 + Math.sin(elapsedSec * 9 + b.id) * 0.2);
      ctx.fillStyle = b.color;
      ctx.fillRect(Math.round(sx - beamW * 0.5), Math.round(sy - beamH), Math.round(beamW), Math.round(beamH));
      ctx.fillRect(Math.round(sx - beamW * 1.4), Math.round(sy - 2), Math.round(beamW * 2.8), 3);

      if (lod === 'close' && b.rarity !== 'common') {
        ctx.globalAlpha = fade;
        ctx.font = 'bold 9px "Courier New", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const tw = ctx.measureText(b.label).width;
        ctx.fillStyle = 'rgba(13, 16, 27, 0.88)';
        ctx.fillRect(Math.round(sx - tw * 0.5 - 3), Math.round(sy - beamH - 13), Math.round(tw + 6), 12);
        ctx.fillStyle = b.color;
        ctx.fillText(b.label, Math.round(sx), Math.round(sy - beamH - 2));
      }
      ctx.restore();
    }
  }

  private renderLightBeams(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
  ): void {
    for (let i = 0; i < world.lightBeams.length; i++) {
      const b = world.lightBeams[i];
      const sx = b.x * pxPerTile + offsetX;
      const sy = b.y * pxPerTile + offsetY;
      const progress = b.age / b.duration;
      const alpha = Math.sin(progress * Math.PI);
      const beamH = pxPerTile * 5.5;
      const outerW = pxPerTile * (0.7 + (1 - alpha) * 0.35);
      const innerW = outerW * 0.42;

      const outerColor =
        b.kind === 'wedding'
          ? 'rgba(255, 184, 222, 0.5)'
          : b.kind === 'levelup'
            ? 'rgba(245, 194, 66, 0.45)'
            : b.kind === 'logout'
              ? 'rgba(152, 105, 255, 0.45)'
              : 'rgba(56, 217, 245, 0.45)';
      const innerColor =
        b.kind === 'wedding'
          ? 'rgba(255, 240, 248, 0.9)'
          : b.kind === 'levelup'
            ? 'rgba(255, 240, 138, 0.85)'
            : 'rgba(166, 246, 255, 0.85)';

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = outerColor;
      ctx.fillRect(Math.round(sx - outerW * 0.5), Math.round(sy - beamH), Math.round(outerW), Math.round(beamH + pxPerTile * 0.3));
      ctx.fillStyle = innerColor;
      ctx.fillRect(Math.round(sx - innerW * 0.5), Math.round(sy - beamH), Math.round(innerW), Math.round(beamH + pxPerTile * 0.3));

      const ringY =
        b.kind === 'logout'
          ? sy - (1 - progress) * beamH * 0.55
          : sy - progress * beamH * 0.55;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(sx - outerW * 0.65), Math.round(ringY), Math.round(outerW * 1.3), 2);
      ctx.restore();
    }
  }

  private renderFloatingNumbers(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    zoom: number,
  ): void {
    const baseSize = Math.max(10, Math.min(15, Math.round(6 + zoom * 3)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < world.floatingNumbers.length; i++) {
      const f = world.floatingNumbers[i];
      const sx = Math.round(f.x * pxPerTile + offsetX);
      const sy = Math.round(f.y * pxPerTile + offsetY);
      const alpha = Math.max(0, 1 - Math.pow(f.age / f.duration, 2));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `bold ${f.critical ? baseSize + 2 : baseSize}px "Courier New", ui-monospace, monospace`;
      ctx.fillStyle = '#141524';
      ctx.fillText(f.text, sx + 1, sy + 1);
      ctx.fillText(f.text, sx - 1, sy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, sx, sy);
      ctx.restore();
    }
  }

  private renderMacroOverlay(
    ctx: CanvasRenderingContext2D,
    world: WorldState,
    offsetX: number,
    offsetY: number,
    pxPerTile: number,
    elapsedSec: number,
  ): void {
    ctx.save();
    ctx.textAlign = 'center';

    for (const zone of world.zoneLabels) {
      const sx = Math.round(zone.tileX * pxPerTile + offsetX);
      const sy = Math.round(zone.tileY * pxPerTile + offsetY);

      const accent =
        zone.kind === 'town' || zone.kind === 'landmark'
          ? '#38d9f5'
          : zone.kind === 'gate'
            ? '#9869ff'
            : zone.kind === 'lawn' || zone.kind === 'outpost'
              ? '#7cc968'
              : '#f5c242';

      ctx.font = 'bold 11px "Courier New", ui-monospace, monospace';
      const titleW = ctx.measureText(zone.name).width;
      ctx.font = '9px "Courier New", ui-monospace, monospace';
      const subW = ctx.measureText(zone.subtitle).width;
      const boxW = Math.round(Math.max(titleW, subW) + 16);
      const boxH = 28;

      ctx.fillStyle = 'rgba(13, 17, 29, 0.88)';
      ctx.fillRect(sx - boxW * 0.5, sy - boxH * 0.5, boxW, boxH);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - boxW * 0.5 + 0.5, sy - boxH * 0.5 + 0.5, boxW - 1, boxH - 1);

      ctx.font = 'bold 11px "Courier New", ui-monospace, monospace';
      ctx.fillStyle = accent;
      ctx.textBaseline = 'top';
      ctx.fillText(zone.name, sx, sy - boxH * 0.5 + 4);

      ctx.font = '9px "Courier New", ui-monospace, monospace';
      ctx.fillStyle = '#9ba6c2';
      ctx.fillText(zone.subtitle, sx, sy - boxH * 0.5 + 16);
    }

    // Active MVP Boss hotspot badge on FAR zoom!
    if (world.activeMvpBoss && world.activeMvpBoss.alive) {
      const boss = world.activeMvpBoss;
      const bx = Math.round(boss.x * pxPerTile + offsetX);
      const by = Math.round(boss.y * pxPerTile + offsetY);
      const pulse = 0.65 + Math.sin(elapsedSec * 6) * 0.35;
      const text = `★ MVP: ${boss.name} (Lv.${boss.level})`;
      ctx.font = 'bold 10px "Courier New", ui-monospace, monospace';
      const tw = Math.round(ctx.measureText(text).width + 14);
      ctx.fillStyle = `rgba(56, 12, 22, ${0.85 * pulse + 0.15})`;
      ctx.fillRect(bx - tw * 0.5, by - 22, tw, 18);
      ctx.strokeStyle = '#ff6b7a';
      ctx.strokeRect(bx - tw * 0.5 + 0.5, by - 21.5, tw - 1, 17);
      ctx.fillStyle = '#fff08a';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx, by - 13);
    }

    const guildCounts = new Map<string, number>();
    for (const a of world.agents) {
      if (a.online && a.guildTag) {
        guildCounts.set(a.guildTag, (guildCounts.get(a.guildTag) ?? 0) + 1);
      }
    }
    let topGuild = '';
    let topCount = 0;
    for (const [g, c] of guildCounts) {
      if (c > topCount) {
        topGuild = g;
        topCount = c;
      }
    }
    if (topGuild) {
      const gx = Math.round(16 * pxPerTile + offsetX);
      const gy = Math.round(5.5 * pxPerTile + offsetY);
      const text = `⚑ <${topGuild}> ACTIVE (${topCount})`;
      ctx.font = 'bold 10px "Courier New", ui-monospace, monospace';
      const tw = Math.round(ctx.measureText(text).width + 14);
      ctx.fillStyle = 'rgba(24, 19, 48, 0.9)';
      ctx.fillRect(gx - tw * 0.5, gy - 9, tw, 18);
      ctx.strokeStyle = '#9869ff';
      ctx.strokeRect(gx - tw * 0.5 + 0.5, gy - 8.5, tw - 1, 17);
      ctx.fillStyle = '#e3d6ff';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, gx, gy);
    }

    ctx.restore();
  }
}
