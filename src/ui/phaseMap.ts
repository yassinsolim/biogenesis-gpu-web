import type { App } from '../app';
import { PHASE, PRESETS, saddleNodeKill } from '../models/grayScott';
import { colormap, type Theme } from '../render/themes';

const REFRESH_MS = 200;

const toX = (kill: number, size: number) => ((kill - PHASE.kMin) / (PHASE.kMax - PHASE.kMin)) * size;
const toY = (feed: number, size: number) => (1 - (feed - PHASE.fMin) / (PHASE.fMax - PHASE.fMin)) * size;

/** Draws the live (feed, kill) map and lets the user pick a point on it. */
export class PhaseMapView {
  private readonly context: CanvasRenderingContext2D;
  private readonly pixels: Uint8Array;
  private readonly picture: ImageData;
  private readonly buffer = document.createElement('canvas');
  private theme: Theme | null = null;
  private nextRead = 0;
  private complete = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly app: App,
  ) {
    const { size } = app.phaseMap;
    canvas.width = canvas.height = size * 2;
    this.buffer.width = this.buffer.height = size;
    this.context = canvas.getContext('2d')!;
    this.pixels = new Uint8Array(size * size * 4);
    this.picture = new ImageData(size, size);

    const pick = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const x = (e.clientX - box.left) / box.width;
      const y = (e.clientY - box.top) / box.height;
      this.choose(PHASE.fMin + (1 - y) * (PHASE.fMax - PHASE.fMin), PHASE.kMin + x * (PHASE.kMax - PHASE.kMin));
    };
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pick(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (canvas.hasPointerCapture(e.pointerId)) pick(e);
    });
    canvas.addEventListener('keydown', (e) => {
      const change = { ArrowUp: [5, 0], ArrowDown: [-5, 0], ArrowRight: [0, 5], ArrowLeft: [0, -5] }[e.key];
      if (!change) return;
      e.preventDefault();
      const { feed, kill } = app.state.params;
      this.choose(feed! + change[0]! * 1e-4, kill! + change[1]! * 1e-4);
    });
  }

  private choose(feed: number, kill: number): void {
    const round = (v: number) => Math.round(v * 1e4) / 1e4;
    this.app.setParam('feed', round(feed));
    this.app.setParam('kill', round(kill));
  }

  /** Call once per frame while the exhibit is open. */
  update(now: number, theme: Theme): void {
    const stale = theme !== this.theme || !this.complete;
    if (stale && now >= this.nextRead) {
      this.nextRead = now + REFRESH_MS;
      this.complete = this.app.phaseMap.finished;
      this.theme = theme;
      this.app.phaseMap.draw(this.pixels);
      this.colorize(theme);
    }
    this.draw(theme);
  }

  private colorize(theme: Theme): void {
    const { size } = this.app.phaseMap;
    const colors = new Uint32Array(colormap(theme.stops).buffer);
    const out = new Uint32Array(this.picture.data.buffer);
    for (let y = 0; y < size; y++) {
      const source = (size - 1 - y) * size;
      for (let x = 0; x < size; x++) out[y * size + x] = colors[this.pixels[(source + x) * 4]!]!;
    }
    this.buffer.getContext('2d')!.putImageData(this.picture, 0, 0);
  }

  private draw(theme: Theme): void {
    const { context: c, canvas } = this;
    const size = canvas.width;
    c.drawImage(this.buffer, 0, 0, size, size);

    c.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    c.lineWidth = 2;
    c.setLineDash([8, 8]);
    c.beginPath();
    for (let i = 1; i <= 80; i++) {
      const feed = (i / 80) * PHASE.fMax;
      c.lineTo(toX(saddleNodeKill(feed), size), toY(feed, size));
    }
    c.stroke();
    c.setLineDash([]);

    for (const { params } of PRESETS) {
      c.beginPath();
      c.arc(toX(params.kill!, size), toY(params.feed!, size), 6, 0, 2 * Math.PI);
      c.fillStyle = '#000';
      c.fill();
      c.strokeStyle = '#fff';
      c.stroke();
    }

    const x = toX(this.app.state.params.kill!, size);
    const y = toY(this.app.state.params.feed!, size);
    for (const [color, width] of [['#000', 7], [theme.accent, 3]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.arc(x, y, 14, 0, 2 * Math.PI);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        c.moveTo(x + dx * 14, y + dy * 14);
        c.lineTo(x + dx * 30, y + dy * 30);
      }
      c.stroke();
    }
  }
}
