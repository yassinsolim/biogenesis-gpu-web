import type { Rng } from './rng';
import type { ParamSpec, Preset } from './types';

export const SPECIES = 6;
export const COUNTS = [2048, 4096, 6144] as const;
export const DT = 0.02;
/** Particle count for which the interaction radius is given. */
const REFERENCE_COUNT = 6144;
/** Smaller populations get a larger radius, so each particle keeps about the same number of neighbours. */
export const radiusScale = (count: number): number => Math.sqrt(REFERENCE_COUNT / count);
/** Radius in which the cursor pulls or pushes. */
export const CURSOR_RADIUS = 0.25;

export const PARAMS: ParamSpec[] = [
  { key: 'radius', label: 'Interaction radius', min: 0.02, max: 0.12, step: 0.005 },
  { key: 'core', label: 'Repulsive core', min: 0.1, max: 0.6, step: 0.01 },
  { key: 'strength', label: 'Force strength', min: 1, max: 30, step: 0.5 },
  { key: 'damping', label: 'Friction', min: 0.02, max: 0.9, step: 0.01 },
];

/** 36 values from -1 to 1. Row i, column j says how strongly species i is drawn to species j. */
export type Matrix = readonly number[];

export interface ParticlePreset extends Preset {
  matrix: Matrix;
  spawn: 'everywhere' | 'discs';
}

/** A matrix in which the force depends only on how many steps species j comes after species i. */
const cyclic = (offsets: readonly number[]): number[] =>
  Array.from({ length: SPECIES * SPECIES }, (_, n) => offsets[((n % SPECIES) - Math.floor(n / SPECIES) + SPECIES) % SPECIES]!);

export const PRESETS: ParticlePreset[] = [
  {
    id: 'snakes',
    name: 'Predator-Prey Snakes',
    note: 'Each colour chases the next one harder than it is chased back, so striped chains crawl across the plate.',
    matrix: cyclic([0.4, 0.5, -0.5, -0.8, -0.5, 0.3]),
    spawn: 'everywhere',
    params: { radius: 0.055, core: 0.5, strength: 12, damping: 0.3 },
  },
  {
    id: 'organelles',
    name: 'Cellular Organelles',
    note: 'Two families of three species build cells with a nucleus and a membrane. The families avoid each other.',
    matrix: [
      0.6, 0.2, 0, -0.6, -0.6, -0.6,
      0.9, 0.1, 0.2, -0.6, -0.6, -0.6,
      0.9, 0.3, 0.1, -0.3, -0.3, -0.3,
      -0.6, -0.6, -0.6, 0.6, 0.2, 0,
      -0.6, -0.6, -0.6, 0.9, 0.1, 0.2,
      -0.3, -0.3, -0.3, 0.9, 0.3, 0.1,
    ],
    spawn: 'everywhere',
    params: { radius: 0.1, core: 0.5, strength: 10, damping: 0.35 },
  },
  {
    id: 'galaxies',
    name: 'Orbital Galaxies',
    note: 'With little friction, dense cores swing around each other and pull out long arms.',
    matrix: cyclic([0.6, 0.6, -0.8, -0.3, -0.3, -0.9]),
    spawn: 'discs',
    params: { radius: 0.08, core: 0.4, strength: 8, damping: 0.08 },
  },
  {
    id: 'chains',
    name: 'Symbiotic Chains',
    note: 'Neighbouring colours need each other equally. They stack into long, calm ribbons.',
    matrix: cyclic([-0.1, 0.9, -0.7, -0.7, -0.7, 0.9]),
    spawn: 'everywhere',
    params: { radius: 0.055, core: 0.5, strength: 12, damping: 0.3 },
  },
];

/**
 * Force at distance `r`, given as a share of the interaction radius. Positive values attract.
 * Inside the core every pair repels. Outside it, a triangle peaks at `attraction` and falls to 0 at the edge.
 */
export function pairForce(r: number, attraction: number, core: number): number {
  if (r < core) return r / core - 1;
  if (r < 1) return attraction * (1 - Math.abs(2 * r - 1 - core) / (1 - core));
  return 0;
}

/** Shortest way from `a` to `b` on a wrapping axis of length 1. */
export const wrapDelta = (a: number, b: number): number => {
  const d = b - a;
  return d - Math.round(d);
};

export interface ForceSettings {
  radius: number;
  core: number;
  strength: number;
  damping: number;
}

/** One step for interleaved (x, y, vx, vy) particles. Particle i belongs to species i mod 6. */
export function stepParticles(state: Float32Array, out: Float32Array, matrix: Matrix, s: ForceSettings): void {
  const count = state.length / 4;
  const radius = s.radius * radiusScale(count);
  for (let i = 0; i < count; i++) {
    const x = state[i * 4]!;
    const y = state[i * 4 + 1]!;
    const row = (i % SPECIES) * SPECIES;
    let ax = 0;
    let ay = 0;
    for (let j = 0; j < count; j++) {
      const dx = wrapDelta(x, state[j * 4]!);
      const dy = wrapDelta(y, state[j * 4 + 1]!);
      const d = Math.hypot(dx, dy);
      if (d === 0 || d >= radius) continue;
      const f = pairForce(d / radius, matrix[row + (j % SPECIES)]!, s.core) / d;
      ax += dx * f;
      ay += dy * f;
    }
    const gain = s.strength * radius * DT;
    const vx = state[i * 4 + 2]! * (1 - s.damping) + ax * gain;
    const vy = state[i * 4 + 3]! * (1 - s.damping) + ay * gain;
    const nx = x + vx * DT;
    const ny = y + vy * DT;
    out[i * 4] = nx - Math.floor(nx);
    out[i * 4 + 1] = ny - Math.floor(ny);
    out[i * 4 + 2] = vx;
    out[i * 4 + 3] = vy;
  }
}

export function seedParticles(count: number, spawn: ParticlePreset['spawn'], rng: Rng): Float32Array {
  const state = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let x = rng();
    let y = rng();
    if (spawn === 'discs') {
      const disc = Math.floor(rng() * 5);
      const r = 0.13 * Math.sqrt(x);
      const a = y * 2 * Math.PI;
      const turn = (disc / 5) * 2 * Math.PI;
      x = 0.5 + 0.3 * Math.cos(turn) + r * Math.cos(a);
      y = 0.5 + 0.3 * Math.sin(turn) + r * Math.sin(a);
    }
    state[i * 4] = x - Math.floor(x);
    state[i * 4 + 1] = y - Math.floor(y);
  }
  return state;
}

/** Moves every value by up to ±0.5 and keeps it in range. */
export const mutateMatrix = (matrix: Matrix, rng: Rng): number[] =>
  matrix.map((v) => Math.round(Math.min(1, Math.max(-1, v + (rng() - 0.5))) * 100) / 100);
