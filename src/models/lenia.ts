import { ORGANISMS, type Organism } from './organisms';
import type { Rng } from './rng';
import type { ParamSpec, Point, Preset } from './types';

export const GRID = 256;
/** Width of each bell in the ring kernel, as a share of the ring. */
export const KERNEL_WIDTH = 0.15;

export const PARAMS: ParamSpec[] = [
  { key: 'mu', label: 'Growth centre μ', min: 0.05, max: 0.45, step: 0.0005 },
  { key: 'sigma', label: 'Growth width σ', min: 0.005, max: 0.08, step: 0.0001 },
  { key: 'dt', label: 'Time step', min: 0.02, max: 0.2, step: 0.01 },
  { key: 'brush', label: 'Eraser size', min: 4, max: 40, step: 1, unit: 'px' },
];

export interface LeniaPreset extends Preset {
  organism: keyof typeof ORGANISMS;
  /** Kernel radius in cells. */
  radius: number;
  /** Height of each concentric ring of the kernel, from the inside out. */
  rings: readonly number[];
  /** Rows and columns of the starting colony, or a list of places. */
  colony: number | readonly Point[];
  /** Direction shared by all organisms in radians. `null` gives each its own. */
  heading: number | null;
}

export const PRESETS: LeniaPreset[] = [
  {
    id: 'orbium',
    name: 'Orbium Glider Fleet',
    note: 'Gliders keep their shape while they cross the plate. Head-on collisions are usually fatal.',
    organism: 'orbium',
    radius: 13,
    rings: [1],
    colony: 4,
    heading: 0.35,
    params: { mu: 0.155, sigma: 0.015, dt: 0.1, brush: 14 },
  },
  {
    id: 'gemium',
    name: 'Self-Replicating Gemium',
    note: 'A star holds still for a moment, then divides. Its descendants fill the plate and keep pulsing.',
    organism: 'gemium',
    radius: 16,
    rings: [0.75, 1],
    colony: [
      [0.24, 0.24],
      [0.74, 0.46],
      [0.4, 0.78],
    ],
    heading: null,
    params: { mu: 0.1484, sigma: 0.0179, dt: 0.1, brush: 14 },
  },
  {
    id: 'scutium',
    name: 'Scutium Swarm',
    note: 'Heavy shielded gliders travel in formation. Turn one against the others and the swarm dissolves into stripes.',
    organism: 'scutium',
    radius: 16,
    rings: [0.5, 1],
    colony: 4,
    heading: 0.35,
    params: { mu: 0.3155, sigma: 0.0571, dt: 0.1, brush: 14 },
  },
  {
    id: 'petals',
    name: 'Symbiotic Petals',
    note: 'Three-armed organisms spin in place and nudge their neighbours without touching.',
    organism: 'petals',
    radius: 13,
    rings: [1],
    colony: 4,
    heading: null,
    params: { mu: 0.16, sigma: 0.0217, dt: 0.1, brush: 14 },
  },
];

/** Bell curve exp(-(x - m)² / 2s²). */
const bell = (x: number, m: number, s: number): number => Math.exp(-((x - m) ** 2) / (2 * s * s));

/** Growth rate for a neighbourhood density `u`: +1 at `mu`, -1 far from it. */
export const growth = (u: number, mu: number, sigma: number): number => 2 * bell(u, mu, sigma) - 1;

export interface Kernel {
  radius: number;
  /** (2 · radius + 1)² weights that add up to 1. */
  weights: Float64Array;
}

export function ringKernel(radius: number, rings: readonly number[]): Kernel {
  const width = 2 * radius + 1;
  const weights = new Float64Array(width * width);
  let sum = 0;
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const r = Math.hypot(x, y) / radius;
      if (r >= 1) continue;
      const ring = Math.floor(r * rings.length);
      const w = rings[ring]! * bell(r * rings.length - ring, 0.5, KERNEL_WIDTH);
      weights[(y + radius) * width + x + radius] = w;
      sum += w;
    }
  }
  for (let i = 0; i < weights.length; i++) weights[i]! /= sum;
  return { radius, weights };
}

/**
 * The kernel as (dx, dy, weight, 0) for the quadrant dx > 0, dy ≥ 0. Turning each tap by 90° three times
 * gives the rest, so the shader needs one weight for four cells. Only the centre is left over.
 */
export function kernelTaps(kernel: Kernel): { taps: Float32Array; centre: number } {
  const { radius, weights } = kernel;
  const width = 2 * radius + 1;
  const taps: number[] = [];
  for (let y = 0; y <= radius; y++) {
    for (let x = 1; x <= radius; x++) {
      const w = weights[(y + radius) * width + x + radius]!;
      if (w > 0) taps.push(x, y, w, 0);
    }
  }
  return { taps: new Float32Array(taps), centre: weights[radius * width + radius]! };
}

export function stepLenia(
  field: Float32Array,
  out: Float32Array,
  size: number,
  kernel: Kernel,
  mu: number,
  sigma: number,
  dt: number,
): void {
  const { taps, centre } = kernelTaps(kernel);
  const at = (x: number, y: number) => field[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const own = field[y * size + x]!;
      let u = centre * own;
      for (let i = 0; i < taps.length; i += 4) {
        const dx = taps[i]!;
        const dy = taps[i + 1]!;
        u += taps[i + 2]! * (at(x + dx, y + dy) + at(x - dy, y + dx) + at(x - dx, y - dy) + at(x + dy, y - dx));
      }
      out[y * size + x] = Math.min(1, Math.max(0, own + dt * growth(u, mu, sigma)));
    }
  }
}

export interface Patch {
  size: number;
  cells: Float32Array;
}

/** Draws an organism turned by `angle` radians into a square patch large enough for any angle. */
export function rotateOrganism(organism: Organism, angle: number): Patch {
  const source = Uint8Array.from(atob(organism.data), (c) => c.charCodeAt(0));
  const n = organism.size;
  const size = Math.ceil((n * Math.SQRT2) / 2) * 2;
  const cells = new Float32Array(size * size);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : source[y * n + x]! / 255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5 - size / 2;
      const py = y + 0.5 - size / 2;
      const sx = cos * px + sin * py + n / 2 - 0.5;
      const sy = -sin * px + cos * py + n / 2 - 0.5;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const tx = sx - x0;
      const ty = sy - y0;
      cells[y * size + x] =
        (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
    }
  }
  return { size, cells };
}

/** Adds a patch to a wrapping field. Where they overlap, the denser cell stays. */
export function stampPatch(field: Float32Array, size: number, patch: Patch, centre: Point): void {
  const x0 = Math.round(centre[0] * size) - patch.size / 2 + size;
  const y0 = Math.round(centre[1] * size) - patch.size / 2 + size;
  for (let y = 0; y < patch.size; y++) {
    for (let x = 0; x < patch.size; x++) {
      const i = ((y0 + y) % size) * size + ((x0 + x) % size);
      field[i] = Math.max(field[i]!, patch.cells[y * patch.size + x]!);
    }
  }
}

export const organismPatch = (preset: LeniaPreset, rng: Rng): Patch =>
  rotateOrganism(ORGANISMS[preset.organism], preset.heading ?? rng() * 2 * Math.PI);

/** Places the starting colony. Every other row is shifted, which keeps neighbours as far apart as possible. */
export function seedLenia(size: number, preset: LeniaPreset, rng: Rng): Float32Array {
  const field = new Float32Array(size * size);
  const jitter = () => (rng() - 0.5) * 0.016;
  const { colony } = preset;
  const places: Point[] = [];
  if (typeof colony === 'number') {
    for (let row = 0; row < colony; row++) {
      for (let column = 0; column < colony; column++) places.push([(column + 0.25 + 0.5 * (row % 2)) / colony, (row + 0.5) / colony]);
    }
  } else places.push(...colony);
  for (const [x, y] of places) stampPatch(field, size, organismPatch(preset, rng), [x + jitter(), y + jitter()]);
  return field;
}
