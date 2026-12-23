import { AGENT_TINTS, PALETTE, type AgentTint } from './Palette';
import {
  BIOME_MONSTER_MATRICES,
  BIOME_TILE_MATRICES,
  BOAT_MATRIX,
} from './BiomeMatrices';
import { BOSS_MATRICES, PHASE3_PROP_MATRICES } from './BossMatrices';
import {
  BUILDING_MATRICES,
  CLASS_MATRICES,
  EMOTE_MATRICES,
  MONSTER_MATRICES,
  PET_MATRICES,
  TILE_MATRICES,
  type PixelMatrix,
} from './SpriteMatrices';
import type { AgentClass, EmoteType, MonsterKind } from '../types/agent';
import type { MvpBossId } from '../types/endgame';
import type { BuildingKind } from '../types/world';

export interface SpriteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Generates an offscreen HTML5 Canvas 2D sprite atlas at boot from genuine
 * pixel-matrix definitions. Zero external image files required.
 */
export class SpriteAtlas {
  readonly canvas: HTMLCanvasElement;
  /** Pre-rendered 48x48 soft warm-amber light halo (Performance Rule: zero per-frame gradients) */
  readonly haloWarm: HTMLCanvasElement;
  /** Pre-rendered 48x48 soft cyan light halo */
  readonly haloCyan: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprites = new Map<string, SpriteRect>();

  private cursorX = 0;
  private cursorY = 0;
  private rowHeight = 0;
  private readonly atlasWidth = 512;
  private readonly atlasHeight = 640;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.atlasWidth;
    this.canvas.height = this.atlasHeight;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to initialize offscreen sprite atlas context');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
    this.haloWarm = this.bakeLightHalo('255, 186, 92');
    this.haloCyan = this.bakeLightHalo('64, 224, 255');
    this.buildAll();
  }

  private bakeLightHalo(rgb: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    const gctx = c.getContext('2d');
    if (!gctx) return c;
    const grad = gctx.createRadialGradient(24, 24, 2, 24, 24, 24);
    grad.addColorStop(0, `rgba(${rgb}, 0.82)`);
    grad.addColorStop(0.42, `rgba(${rgb}, 0.34)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 48, 48);
    return c;
  }

  private allocate(w: number, h: number): SpriteRect {
    if (this.cursorX + w > this.atlasWidth) {
      this.cursorX = 0;
      this.cursorY += this.rowHeight + 1;
      this.rowHeight = 0;
    }
    if (this.cursorY + h > this.atlasHeight) {
      throw new Error(`SpriteAtlas overflow at (${this.cursorX}, ${this.cursorY})`);
    }
    const rect: SpriteRect = { x: this.cursorX, y: this.cursorY, w, h };
    this.cursorX += w + 1;
    if (h > this.rowHeight) this.rowHeight = h;
    return rect;
  }

  private bakeMatrix(
    key: string,
    matrix: PixelMatrix,
    tint?: AgentTint,
    flipX = false,
  ): void {
    const h = matrix.length;
    const w = matrix[0].length;
    const rect = this.allocate(w, h);

    for (let py = 0; py < h; py++) {
      const row = matrix[py];
      for (let px = 0; px < w; px++) {
        const ch = row[px];
        if (ch === '.' || ch === ' ') continue;

        let color: string | undefined;
        if (tint) {
          if (ch === 'h') color = tint.hairDark;
          else if (ch === 'H') color = tint.hairLight;
          else if (ch === 'e') color = tint.accentDark;
          else if (ch === 'E') color = tint.accentLight;
        }
        if (!color) {
          color = PALETTE[ch];
        }
        if (!color || color === 'transparent') continue;

        const drawX = flipX ? rect.x + (w - 1 - px) : rect.x + px;
        this.ctx.fillStyle = color;
        this.ctx.fillRect(drawX, rect.y + py, 1, 1);
      }
    }

    this.sprites.set(key, rect);
  }

  private buildAll(): void {
    // 1. 16x16 terrain & world tiles
    for (const [name, matrix] of Object.entries(TILE_MATRICES)) {
      this.bakeMatrix(`tile:${name}`, matrix);
    }

    // 2. 16x16 character classes (6 classes x 6 cosmetic tints x 3 poses x 2 facings)
    for (const [cls, anim] of Object.entries(CLASS_MATRICES)) {
      for (let t = 0; t < AGENT_TINTS.length; t++) {
        const tint = AGENT_TINTS[t];
        this.bakeMatrix(`char:${cls}:${t}:walk0:1`, anim.walk0, tint, false);
        this.bakeMatrix(`char:${cls}:${t}:walk1:1`, anim.walk1, tint, false);
        this.bakeMatrix(`char:${cls}:${t}:sit:1`, anim.sit, tint, false);
        this.bakeMatrix(`char:${cls}:${t}:walk0:-1`, anim.walk0, tint, true);
        this.bakeMatrix(`char:${cls}:${t}:walk1:-1`, anim.walk1, tint, true);
        this.bakeMatrix(`char:${cls}:${t}:sit:-1`, anim.sit, tint, true);
      }
    }

    // 3. 16x16 monsters (2 frames x 2 facings)
    for (const [kind, frames] of Object.entries(MONSTER_MATRICES)) {
      this.bakeMatrix(`mon:${kind}:0:1`, frames[0], undefined, false);
      this.bakeMatrix(`mon:${kind}:1:1`, frames[1], undefined, false);
      this.bakeMatrix(`mon:${kind}:0:-1`, frames[0], undefined, true);
      this.bakeMatrix(`mon:${kind}:1:-1`, frames[1], undefined, true);
    }

    // 4. 8x8 pixel emotes
    for (const [emote, matrix] of Object.entries(EMOTE_MATRICES)) {
      this.bakeMatrix(`emote:${emote}`, matrix);
    }

    // 5. 8x8 pets
    for (const [stage, matrix] of Object.entries(PET_MATRICES)) {
      this.bakeMatrix(`pet:${stage}`, matrix);
    }

    // 6. 32x32 buildings
    for (const [building, matrix] of Object.entries(BUILDING_MATRICES)) {
      this.bakeMatrix(`bldg:${building}`, matrix);
    }

    // 7. Phase 3: 24x24 MVP Field Bosses (2 facings each)
    for (const [bossId, matrix] of Object.entries(BOSS_MATRICES)) {
      this.bakeMatrix(`boss:${bossId}:1`, matrix, undefined, false);
      this.bakeMatrix(`boss:${bossId}:-1`, matrix, undefined, true);
    }

    // 8. Phase 3: 16x16 Tombstone, Anomalies, Legend Statue, Glitch Alt
    for (const [prop, matrix] of Object.entries(PHASE3_PROP_MATRICES)) {
      this.bakeMatrix(`prop:${prop}`, matrix);
    }

    // 9. World Expansion: 5-Axis Biome Tiles, Snow Monsters, and 16x16 Boat
    for (const [name, matrix] of Object.entries(BIOME_TILE_MATRICES)) {
      this.bakeMatrix(`tile:${name}`, matrix);
    }
    for (const [kind, frames] of Object.entries(BIOME_MONSTER_MATRICES)) {
      this.bakeMatrix(`mon:${kind}:0:1`, frames[0], undefined, false);
      this.bakeMatrix(`mon:${kind}:1:1`, frames[1], undefined, false);
      this.bakeMatrix(`mon:${kind}:0:-1`, frames[0], undefined, true);
      this.bakeMatrix(`mon:${kind}:1:-1`, frames[1], undefined, true);
    }
    this.bakeMatrix('prop:boat:1', BOAT_MATRIX, undefined, false);
    this.bakeMatrix('prop:boat:-1', BOAT_MATRIX, undefined, true);
  }

  get(key: string): SpriteRect {
    const rect = this.sprites.get(key);
    if (!rect) {
      throw new Error(`Missing sprite key in atlas: ${key}`);
    }
    return rect;
  }

  getBoatSprite(facing: -1 | 1): SpriteRect {
    return this.get(`prop:boat:${facing}`);
  }

  getClassSprite(
    agentClass: AgentClass,
    tintIndex: number,
    pose: 'walk0' | 'walk1' | 'sit',
    facing: -1 | 1,
  ): SpriteRect {
    const t = Math.abs(tintIndex) % AGENT_TINTS.length;
    return this.get(`char:${agentClass}:${t}:${pose}:${facing}`);
  }

  getMonsterSprite(kind: MonsterKind, frame: 0 | 1, facing: -1 | 1): SpriteRect {
    return this.get(`mon:${kind}:${frame}:${facing}`);
  }

  getBossSprite(bossId: MvpBossId, facing: -1 | 1): SpriteRect {
    return this.get(`boss:${bossId}:${facing}`);
  }

  getEmoteSprite(emote: EmoteType): SpriteRect {
    return this.get(`emote:${emote}`);
  }

  getBuildingSprite(kind: BuildingKind): SpriteRect {
    const mapped = kind === 'shrine' ? 'memorial' : kind;
    return this.get(`bldg:${mapped}`);
  }

  drawSprite(
    targetCtx: CanvasRenderingContext2D,
    rect: SpriteRect,
    dx: number,
    dy: number,
    dw = rect.w,
    dh = rect.h,
  ): void {
    targetCtx.drawImage(
      this.canvas,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      Math.round(dx),
      Math.round(dy),
      Math.round(dw),
      Math.round(dh),
    );
  }
}
