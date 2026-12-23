export interface LoopCallbacks {
  /** Fixed-step simulation update (dt in seconds, typically 1/30s) */
  onSimTick: (dt: number, elapsedSec: number) => void;
  /** 60 FPS render update (dt in seconds, interpolation alpha) */
  onRender: (dt: number, elapsedSec: number, fps: number) => void;
}

/**
 * Decoupled 60 FPS render loop with fixed-timestep simulation accumulator.
 */
export class GameLoop {
  private readonly callbacks: LoopCallbacks;
  private readonly simStep: number;
  private rafId: number | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private elapsedSec = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;

  constructor(callbacks: LoopCallbacks, simHz = 30) {
    this.callbacks = callbacks;
    this.simStep = 1 / simHz;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private frame = (now: number): void => {
    const rawDt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsedSec += rawDt;

    // FPS measurement over 0.5s window
    this.fpsFrames++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    this.accumulator += rawDt;
    let steps = 0;
    const maxSteps = 4;
    while (this.accumulator >= this.simStep && steps < maxSteps) {
      this.callbacks.onSimTick(this.simStep, this.elapsedSec);
      this.accumulator -= this.simStep;
      steps++;
    }

    this.callbacks.onRender(rawDt, this.elapsedSec, this.currentFps);
    this.rafId = requestAnimationFrame(this.frame);
  };
}
