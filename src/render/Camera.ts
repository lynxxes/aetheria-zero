import { TILE_SIZE } from '../types/world';
import type { ViewportTileBounds } from '../sim/WorldState';

export interface CameraFollowTarget {
  x: number;
  y: number;
}

/**
 * Smooth pan/zoom/touch camera with glide-to-coordinate tweening
 * and lock-on agent tracking. Strictly read-only observer control.
 */
export class Camera {
  /** Camera center in world tile coordinates */
  x = 16;
  y = 16.5;
  /** Pixels per world pixel (1.0 = 16px per tile, 2.5 = 40px per tile) */
  zoom = 2.5;
  targetZoom = 2.5;

  readonly minZoom = 0.7;
  readonly maxZoom = 5.0;

  viewportWidth = window.innerWidth;
  viewportHeight = window.innerHeight;

  private glideTarget: { x: number; y: number } | null = null;
  private isDragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private onUserPan?: () => void;
  private onCanvasClick?: (tileX: number, tileY: number) => void;

  attach(
    canvas: HTMLCanvasElement,
    callbacks: {
      onUserPan: () => void;
      onCanvasClick: (tileX: number, tileY: number) => void;
    },
  ): void {
    this.onUserPan = callbacks.onUserPan;
    this.onCanvasClick = callbacks.onCanvasClick;

    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  resize(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
  }

  glideTo(tileX: number, tileY: number, zoom?: number): void {
    this.glideTarget = { x: tileX, y: tileY };
    if (zoom !== undefined) {
      this.targetZoom = this.clampZoom(zoom);
    }
  }

  adjustZoom(factor: number): void {
    this.targetZoom = this.clampZoom(this.targetZoom * factor);
  }

  private clampZoom(z: number): number {
    return Math.max(this.minZoom, Math.min(this.maxZoom, z));
  }

  update(dt: number, followTarget: CameraFollowTarget | null): void {
    // Smooth zoom interpolation
    const zoomLerp = 1 - Math.exp(-dt * 12);
    this.zoom += (this.targetZoom - this.zoom) * zoomLerp;

    if (followTarget && !this.isDragging) {
      this.glideTarget = null;
      const followLerp = 1 - Math.exp(-dt * 9);
      this.x += (followTarget.x - this.x) * followLerp;
      this.y += (followTarget.y - this.y) * followLerp;
      return;
    }

    if (this.glideTarget && !this.isDragging) {
      const glideLerp = 1 - Math.exp(-dt * 7.5);
      this.x += (this.glideTarget.x - this.x) * glideLerp;
      this.y += (this.glideTarget.y - this.y) * glideLerp;
      if (Math.hypot(this.glideTarget.x - this.x, this.glideTarget.y - this.y) < 0.05) {
        this.x = this.glideTarget.x;
        this.y = this.glideTarget.y;
        this.glideTarget = null;
      }
    }
  }

  screenToWorldTile(screenX: number, screenY: number): { x: number; y: number } {
    const pxPerTile = TILE_SIZE * this.zoom;
    const tileX = this.x + (screenX - this.viewportWidth * 0.5) / pxPerTile;
    const tileY = this.y + (screenY - this.viewportHeight * 0.5) / pxPerTile;
    return { x: tileX, y: tileY };
  }

  worldTileToScreen(tileX: number, tileY: number): { x: number; y: number } {
    const pxPerTile = TILE_SIZE * this.zoom;
    return {
      x: (tileX - this.x) * pxPerTile + this.viewportWidth * 0.5,
      y: (tileY - this.y) * pxPerTile + this.viewportHeight * 0.5,
    };
  }

  getVisibleTileBounds(padTiles = 2): ViewportTileBounds {
    const pxPerTile = TILE_SIZE * this.zoom;
    const halfW = this.viewportWidth * 0.5 / pxPerTile + padTiles;
    const halfH = this.viewportHeight * 0.5 / pxPerTile + padTiles;
    return {
      minX: Math.floor(this.x - halfW),
      maxX: Math.ceil(this.x + halfW),
      minY: Math.floor(this.y - halfH),
      maxY: Math.ceil(this.y + halfH),
    };
  }

  getLodMode(): 'close' | 'mid' | 'far' {
    if (this.zoom >= 1.9) return 'close';
    if (this.zoom >= 1.2) return 'mid';
    return 'far';
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.dragMoved = false;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (this.activePointers.size === 2) {
      this.lastPinchDist = this.getPinchDistance();
      this.dragMoved = true;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      const dist = this.getPinchDistance();
      if (this.lastPinchDist > 0 && dist > 0) {
        this.targetZoom = this.clampZoom(this.targetZoom * (dist / this.lastPinchDist));
      }
      this.lastPinchDist = dist;
      return;
    }

    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      if (!this.dragMoved) {
        this.dragMoved = true;
        this.glideTarget = null;
        this.onUserPan?.();
      }
    }

    const pxPerTile = TILE_SIZE * this.zoom;
    this.x -= dx / pxPerTile;
    this.y -= dy / pxPerTile;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const wasTracked = this.activePointers.delete(e.pointerId);
    if (!wasTracked) return;

    if (this.activePointers.size === 0) {
      if (this.isDragging && !this.dragMoved && e.button === 0) {
        const tile = this.screenToWorldTile(e.clientX, e.clientY);
        this.onCanvasClick?.(tile.x, tile.y);
      }
      this.isDragging = false;
      this.lastPinchDist = 0;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    const before = this.screenToWorldTile(e.clientX, e.clientY);
    this.targetZoom = this.clampZoom(this.targetZoom * factor);

    // Subtle zoom-toward-cursor pull when not locked onto an agent
    if (!this.glideTarget) {
      const nextPx = TILE_SIZE * this.targetZoom;
      const desiredX = before.x - (e.clientX - this.viewportWidth * 0.5) / nextPx;
      const desiredY = before.y - (e.clientY - this.viewportHeight * 0.5) / nextPx;
      this.x += (desiredX - this.x) * 0.25;
      this.y += (desiredY - this.y) * 0.25;
    }
  };

  private getPinchDistance(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}
