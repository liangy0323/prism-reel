import type { AspectRatio, SceneSpec } from '@prism-reel/shared';

export interface Resolution {
  width: number;
  height: number;
}

export const getResolutionForAspect = (aspect: AspectRatio): Resolution => {
  if (aspect === '9:16') return { width: 720, height: 1280 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1280, height: 720 };
};

export interface RenderControllerCallbacks {
  onTimeSync?: (timeSec: number) => void;
}

/**
 * 纯 TS 非响应式渲染控制器（严禁耦合 Vue / Pinia）。
 * 高频 60fps 状态全部保存在普通字段中，UI 进度条按 12fps 节流回调同步。
 */
export class RenderController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scene: SceneSpec;
  private callbacks: RenderControllerCallbacks;

  private currentTime = 0;
  private playing = false;
  private rafId: number | null = null;
  private lastRafMs = 0;
  private lastUiSyncMs = 0;
  private readonly uiSyncIntervalMs = 80;

  constructor(canvas: HTMLCanvasElement, initialScene: SceneSpec, callbacks: RenderControllerCallbacks = {}) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.canvas = canvas;
    this.ctx = ctx;
    this.scene = initialScene;
    this.callbacks = callbacks;
    this.applyResolution(initialScene.aspectRatio);
    this.renderAt(0);
  }

  public setScene(scene: SceneSpec): void {
    const ratioChanged = this.scene.aspectRatio !== scene.aspectRatio;
    this.scene = scene;
    if (ratioChanged) {
      this.applyResolution(scene.aspectRatio);
    }
    this.renderAt(this.currentTime);
  }

  public seek(timeSec: number): void {
    const clamped = Math.max(0, Math.min(this.scene.durationSec, timeSec));
    this.currentTime = clamped;
    this.renderAt(clamped);
    this.callbacks.onTimeSync?.(clamped);
  }

  public play(): void {
    if (this.playing) return;
    this.playing = true;
    this.lastRafMs = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  public pause(): void {
    this.playing = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public dispose(): void {
    this.pause();
  }

  /**
   * 确定性逐帧渲染入口：同一 (t, scene) 在预览、拖动、离线导出时产出完全一致的画面。
   */
  public renderAt(t: number): void {
    const { ctx, canvas, scene } = this;
    const W = canvas.width;
    const H = canvas.height;
    const { palette } = scene;

    // 确定性 120 BPM 脉冲能量（Step 0 骨架阶段先用纯数学脉冲，后续接入 WebGL Shader + Audio Worker）
    const beatPhase = (t * 2) % 1;
    const pulse = Math.pow(Math.max(0, 1 - beatPhase * 3), 2);

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    const orbs = [
      { x: 0.28 + 0.2 * Math.sin(t * 0.6), y: 0.32 + 0.16 * Math.cos(t * 0.45), color: palette.c1 },
      { x: 0.74 + 0.18 * Math.cos(t * 0.5), y: 0.36 + 0.2 * Math.sin(t * 0.62), color: palette.c2 },
      { x: 0.5 + 0.22 * Math.sin(t * 0.4 + 2), y: 0.78 + 0.14 * Math.cos(t * 0.52), color: palette.c3 },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const baseRadius = Math.max(W, H) * (0.46 + pulse * 0.1);
    for (const orb of orbs) {
      const gx = orb.x * W;
      const gy = orb.y * H;
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, baseRadius);
      grad.addColorStop(0, `${orb.color}88`);
      grad.addColorStop(0.55, `${orb.color}24`);
      grad.addColorStop(1, `${orb.color}00`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(Math.min(W, H) * 0.08)}px -apple-system, "PingFang SC", sans-serif`;
    ctx.fillText(scene.title, W / 2, H * 0.46, W * 0.86);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.font = `500 ${Math.round(Math.min(W, H) * 0.032)}px -apple-system, "PingFang SC", sans-serif`;
    ctx.fillText(scene.subtitle, W / 2, H * 0.56, W * 0.86);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.font = `600 16px monospace`;
    ctx.fillText(`t = ${t.toFixed(2)}s / ${scene.durationSec.toFixed(1)}s · ${W}x${H}`, W / 2, H - 36);
    ctx.restore();
  }

  private applyResolution(aspect: AspectRatio): void {
    const { width, height } = getResolutionForAspect(aspect);
    this.canvas.width = width;
    this.canvas.height = height;
  }

  private tick = (nowMs: number): void => {
    if (!this.playing) return;
    if (this.lastRafMs === 0) {
      this.lastRafMs = nowMs;
    }
    const deltaSec = Math.min(0.1, (nowMs - this.lastRafMs) / 1000);
    this.lastRafMs = nowMs;

    this.currentTime += deltaSec;
    if (this.currentTime >= this.scene.durationSec) {
      this.currentTime = this.currentTime % this.scene.durationSec;
    }

    this.renderAt(this.currentTime);

    if (nowMs - this.lastUiSyncMs >= this.uiSyncIntervalMs) {
      this.lastUiSyncMs = nowMs;
      this.callbacks.onTimeSync?.(this.currentTime);
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
