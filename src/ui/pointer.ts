import type { App } from '../app';
import type { Point } from '../models/types';

/** Turns mouse, pen and touch input on the canvas into strokes. */
export function connectPointer(canvas: HTMLCanvasElement, app: App): void {
  let last: { id: number; at: Point } | null = null;
  const locate = (e: PointerEvent): Point => {
    const box = canvas.getBoundingClientRect();
    const clamp = (v: number) => Math.min(0.9999, Math.max(0, v));
    return [clamp((e.clientX - box.left) / box.width), clamp(1 - (e.clientY - box.top) / box.height)];
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (last || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const at = locate(e);
    last = { id: e.pointerId, at };
    app.stroke({ from: at, to: at, phase: 'down' });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (last?.id !== e.pointerId) return;
    const at = locate(e);
    app.stroke({ from: last.at, to: at, phase: 'move' });
    last.at = at;
  });
  const end = (e: PointerEvent) => {
    if (last?.id !== e.pointerId) return;
    app.stroke({ from: last.at, to: last.at, phase: 'up' });
    last = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}
