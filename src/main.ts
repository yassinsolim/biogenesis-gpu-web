import './style.css';
import { App } from './app';
import { decodeState } from './state';
import { byId } from './ui/dom';
import { Panel } from './ui/panel';
import { connectPointer } from './ui/pointer';

declare global {
  interface Window {
    /** The running app, for the browser console and the browser tests. */
    biogenesis?: App;
  }
}

function fail(reason: string): void {
  byId('failure').hidden = false;
  byId('failure').querySelector('p')!.textContent = reason;
}

function start(): void {
  const canvas = byId<HTMLCanvasElement>('view');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return fail('This page needs WebGL 2. Turn on hardware acceleration or try another browser.');
  if (!gl.getExtension('EXT_color_buffer_float')) return fail('This GPU cannot draw into float textures, which every exhibit needs.');

  const app = new App(gl, decodeState(location.hash));
  const panel = new Panel(app);
  window.biogenesis = app;
  connectPointer(canvas, app);

  new ResizeObserver(() => {
    const scale = app.software ? 1 : Math.min(2, devicePixelRatio);
    const size = Math.round(Math.min(canvas.clientWidth * scale, app.software ? 480 : 1600));
    if (size > 0 && size !== canvas.width) canvas.width = canvas.height = size;
  }).observe(canvas);

  addEventListener('hashchange', () => {
    const state = decodeState(location.hash);
    if (state) app.restore(state);
  });

  let running = true;
  canvas.addEventListener('webglcontextlost', () => {
    running = false;
    fail('The GPU was reset. Reload the page to start again.');
  });

  const frame = (now: number) => {
    if (!running) return;
    app.frame(now);
    panel.tick(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

try {
  start();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
  throw error;
}
