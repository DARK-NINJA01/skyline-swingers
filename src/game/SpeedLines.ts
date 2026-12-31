interface SpeedStreak {
  angle: number;
  distRatio: number;
  lengthRatio: number;
  width: number;
  speedMul: number;
}

const STREAK_COUNT = 34;

export class SpeedLinesOverlay {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 0;
  private height = 0;
  private phase = 0;
  private readonly streaks: SpeedStreak[] = [];

  constructor() {
    for (let i = 0; i < STREAK_COUNT; i += 1) {
      const t = i / STREAK_COUNT;
      this.streaks.push({
        angle: t * Math.PI * 2 + (i % 3) * 0.05,
        distRatio: 0.34 + ((i * 7) % 11) * 0.025,
        lengthRatio: 0.14 + ((i * 5) % 9) * 0.025,
        width: 1.2 + (i % 4) * 0.55,
        speedMul: 0.8 + (i % 5) * 0.18,
      });
    }
  }

  attach(container: HTMLElement): void {
    if (typeof document === 'undefined' || !container) {
      return;
    }

    if (this.canvas) {
      this.dispose();
    }

    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '5';

    const w = Math.max(1, container.clientWidth || 1280);
    const h = Math.max(1, container.clientHeight || 720);
    canvas.width = w;
    canvas.height = h;

    container.appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = w;
    this.height = h;
  }

  resize(w: number, h: number): void {
    if (typeof document === 'undefined' || !this.canvas) {
      return;
    }
    const safeW = Math.max(1, Math.floor(Number.isFinite(w) ? w : 1));
    const safeH = Math.max(1, Math.floor(Number.isFinite(h) ? h : 1));
    this.width = safeW;
    this.height = safeH;
    this.canvas.width = safeW;
    this.canvas.height = safeH;
  }

  update(speed: number, dt: number): void {
    if (typeof document === 'undefined' || !this.ctx || !this.canvas) {
      return;
    }

    const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.clearRect(0, 0, w, h);

    const intensity = Math.max(0, Math.min(1, (safeSpeed - 26) / 34));
    if (intensity <= 0.01) {
      return;
    }

    this.phase = (this.phase + safeDt * (3.5 + intensity * 6)) % 1000;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxRadius = Math.hypot(cx, cy);
    const activeCount = Math.floor(STREAK_COUNT * (0.35 + intensity * 0.65));

    ctx.save();
    ctx.lineCap = 'round';

    for (let i = 0; i < activeCount; i += 1) {
      const s = this.streaks[i];
      const pulse = (this.phase * s.speedMul + i * 0.37) % 1;
      const innerR = maxRadius * (s.distRatio + pulse * 0.28);
      const outerR = innerR + maxRadius * s.lengthRatio * (0.6 + intensity * 0.7);
      const cos = Math.cos(s.angle);
      const sin = Math.sin(s.angle);

      const alpha = (1 - Math.abs(pulse - 0.5) * 1.4) * intensity * 0.42;
      if (alpha <= 0.01) {
        continue;
      }

      ctx.strokeStyle = i % 3 === 0
        ? `rgba(125, 211, 252, ${alpha.toFixed(3)})`
        : `rgba(248, 250, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = s.width * (0.8 + intensity * 0.6);

      ctx.beginPath();
      ctx.moveTo(cx + cos * innerR, cy + sin * innerR);
      ctx.lineTo(cx + cos * outerR, cy + sin * outerR);
      ctx.stroke();
    }

    ctx.restore();
  }

  dispose(): void {
    if (this.canvas && this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
    this.canvas = null;
    this.ctx = null;
    this.width = 0;
    this.height = 0;
  }
}
