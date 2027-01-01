import type { Rng } from './rng';
import type { ParamSpec, Preset } from './types';

export const GRID = 512;
/** Diffusion rates for a time step of 1 and the 3 × 3 Laplacian below. */
export const DU = 1;
export const DV = 0.5;
/** U and V inside a drop. Much more V would push U below 0 for a few steps. */
export const DROP = { u: 0.5, v: 0.3 } as const;
/** Laplacian weights: -1 at the centre, `EDGE` for the 4 side neighbours, `CORNER` for the 4 diagonal ones. */
export const EDGE = 0.2;
export const CORNER = 0.05;

/** The part of parameter space covered by the phase map. */
export const PHASE = { kMin: 0.03, kMax: 0.07, fMin: 0, fMax: 0.08 } as const;

export const PARAMS: ParamSpec[] = [
  { key: 'feed', label: 'Feed f', min: PHASE.fMin, max: PHASE.fMax, step: 0.0001 },
  { key: 'kill', label: 'Kill k', min: PHASE.kMin, max: PHASE.kMax, step: 0.0001 },
  { key: 'brush', label: 'Brush size', min: 4, max: 60, step: 1, unit: 'px' },
];

export interface GrayScottPreset extends Preset {
  /** Number of drops of V placed at the start. */
  drops: number;
}

const preset = (id: string, name: string, note: string, feed: number, kill: number, drops: number): GrayScottPreset => ({
  id,
  name,
  note,
  drops,
  params: { feed, kill, brush: 14 },
});

export const PRESETS: GrayScottPreset[] = [
  preset('coral', 'Coral Reef', 'Branches grow outwards and stop where they would touch.', 0.0545, 0.062, 14),
  preset('mitosis', 'Mitosis Cells', 'Each spot stretches, pinches and divides until the plate is full.', 0.03, 0.0625, 10),
  preset('maze', 'Fingerprint Maze', 'Stripes fold into a labyrinth with no crossings.', 0.029, 0.057, 24),
  preset('solitons', 'Pulsing Solitons', 'Spots flare up, open into rings and die, without end.', 0.014, 0.05, 40),
  preset('leopard', 'Leopard Spots', 'Dark spots open in a bright sheet and settle into a grid.', 0.039, 0.058, 30),
  preset('chaos', 'Chaos Waves', 'Wave fronts collide, break apart and start again. They never settle.', 0.018, 0.049, 30),
];

/** One explicit Euler step without clamping, so tests can see whether the scheme itself stays in range. */
export function stepGrayScott(
  u: Float32Array,
  v: Float32Array,
  outU: Float32Array,
  outV: Float32Array,
  size: number,
  feed: number,
  kill: number,
): void {
  for (let y = 0; y < size; y++) {
    const row = y * size;
    const up = ((y + 1) % size) * size;
    const down = ((y + size - 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const l = (x + size - 1) % size;
      const r = (x + 1) % size;
      const i = row + x;
      const lap = (a: Float32Array) =>
        EDGE * (a[row + l]! + a[row + r]! + a[up + x]! + a[down + x]!) +
        CORNER * (a[up + l]! + a[up + r]! + a[down + l]! + a[down + r]!) -
        a[i]!;
      const cu = u[i]!;
      const cv = v[i]!;
      const reaction = cu * cv * cv;
      outU[i] = cu + DU * lap(u) - reaction + feed * (1 - cu);
      outV[i] = cv + DV * lap(v) + reaction - (feed + kill) * cv;
    }
  }
}

/** Interleaved (U, V): a plate of pure U with round drops of V. */
export function seedGrayScott(size: number, drops: number, rng: Rng): Float32Array {
  const field = new Float32Array(size * size * 2);
  for (let i = 0; i < field.length; i += 2) field[i] = 1;
  for (let n = 0; n < drops; n++) {
    const cx = Math.floor(rng() * size);
    const cy = Math.floor(rng() * size);
    const radius = (0.012 + 0.015 * rng()) * size + 2;
    const reach = Math.ceil(radius);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const i = (((cy + dy + size) % size) * size + ((cx + dx + size) % size)) * 2;
        field[i] = DROP.u;
        // A little noise breaks the symmetry of the drop.
        field[i + 1] = DROP.v + 0.1 * (rng() - 0.5);
      }
    }
  }
  return field;
}

/**
 * Largest kill rate at which a uniform state other than "all U" exists. It needs f ≥ 4(f + k)².
 * Patterns live close to this line.
 */
export function saddleNodeKill(feed: number): number {
  return Math.sqrt(feed) / 2 - feed;
}
