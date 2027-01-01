import type { Rng } from './rng';
import type { ParamSpec, Point, Preset } from './types';

export const GRID = 512;
export const COUNTS = [65_536, 131_072, 262_144] as const;
export const MAX_FOOD = 48;
/** Average trail density. The deposit is scaled to reach it, so brightness does not depend on the settings. */
export const MEAN_TRAIL = 0.25;
/** The trail is limited to this before each deposit. */
export const MAX_TRAIL = 12;
/** Trail density at which the sensors saturate. */
export const MAX_SMELL = 3;
/** Share of agents that start again from a food source on each step. */
export const RETURN_RATE = 0.002;
/** Distance an agent moves per step, in cells. */
export const STRIDE = 1;
/** Steps in one beat of a pulsing preset. */
export const PULSE_PERIOD = 240;

export const PARAMS: ParamSpec[] = [
  { key: 'sensorAngle', label: 'Sensor angle', min: 5, max: 90, step: 1, unit: '°' },
  { key: 'sensorDistance', label: 'Sensor distance', min: 2, max: 40, step: 0.5, unit: 'px' },
  { key: 'turn', label: 'Turn speed', min: 5, max: 90, step: 1, unit: '°' },
  { key: 'decay', label: 'Decay rate', min: 0.01, max: 0.3, step: 0.005 },
];

export interface PhysarumPreset extends Preset {
  spawn: 'food' | 'everywhere' | 'spiral';
  food: readonly Point[];
  /** Share by which the sensor distance swings during a beat. */
  pulse: number;
}

const polar = (radius: number, turn: number, squash = 1): Point => [
  0.5 + radius * Math.cos(turn * 2 * Math.PI),
  0.5 + squash * radius * Math.sin(turn * 2 * Math.PI),
];

/** An inner loop line, a hub in its centre and suburbs further out. */
const RING_CITIES: Point[] = [
  [0.5, 0.5],
  ...Array.from({ length: 10 }, (_, i) => polar(0.2, i / 10 + 0.03, 1.15)),
  ...Array.from({ length: 11 }, (_, i) => polar(0.33 + 0.08 * ((i * 7) % 3) * 0.5, i / 11, 1.05)),
];

const SPIRAL_CITIES: Point[] = Array.from({ length: 21 }, (_, i) => polar(0.07 + 0.36 * (i / 20), i * 0.118));

export const PRESETS: PhysarumPreset[] = [
  {
    id: 'rail',
    name: 'Tokyo Rail Ring',
    note: 'A loop of cities and its suburbs. The slime mold links them with few, short lines.',
    spawn: 'everywhere',
    food: RING_CITIES,
    pulse: 0,
    params: { sensorAngle: 30, sensorDistance: 14, turn: 30, decay: 0.06 },
  },
  {
    id: 'web',
    name: 'Vascular Web',
    note: 'No food at all. Veins form, merge and shorten on their own, like a soap film.',
    spawn: 'everywhere',
    food: [],
    pulse: 0,
    params: { sensorAngle: 45, sensorDistance: 18, turn: 45, decay: 0.08 },
  },
  {
    id: 'spiral',
    name: 'Pulsing Spiral',
    note: 'The agents look further ahead and then closer on every beat, so the veins swell and split.',
    spawn: 'spiral',
    food: SPIRAL_CITIES,
    pulse: 0.55,
    params: { sensorAngle: 30, sensorDistance: 14, turn: 30, decay: 0.06 },
  },
];

export type Turn = -1 | 0 | 1;

/**
 * Jones' three-sensor rule. +1 turns left (counter-clockwise), -1 right and 0 keeps the heading.
 * When both sides smell better than the front, `coin` in [0, 1) picks one.
 */
export function steer(left: number, front: number, right: number, coin: number): Turn {
  if (front >= left && front >= right) return 0;
  if (front < left && front < right) return coin < 0.5 ? 1 : -1;
  return left > right ? 1 : -1;
}

/** What each agent adds per step so that the average trail settles at `MEAN_TRAIL`. */
export const depositFor = (agents: number, cells: number, decay: number): number => (MEAN_TRAIL * decay * cells) / agents;

/** One diffusion and decay step: a 3 × 3 average, then the loss. The result never exceeds the input maximum. */
export function diffuseTrail(trail: Float32Array, out: Float32Array, size: number, decay: number): void {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) sum += trail[((y + dy + size) % size) * size + ((x + dx + size) % size)]!;
      }
      out[y * size + x] = Math.min(MAX_TRAIL, Math.max(0, (sum / 9) * (1 - decay)));
    }
  }
}

/** Interleaved (x, y, heading, 0) per agent, with positions in cells. */
export function seedAgents(count: number, preset: Pick<PhysarumPreset, 'spawn' | 'food'>, rng: Rng): Float32Array {
  const agents = new Float32Array(count * 4);
  const wrap = (v: number) => (v - Math.floor(v)) * GRID;
  const { food } = preset;
  const spawn = preset.spawn === 'food' && food.length === 0 ? 'everywhere' : preset.spawn;
  for (let i = 0; i < count; i++) {
    let x = rng();
    let y = rng();
    let heading = rng() * 2 * Math.PI;
    if (spawn === 'food') {
      const city = food[i % food.length]!;
      const r = 0.05 * Math.sqrt(x);
      const a = y * 2 * Math.PI;
      x = city[0] + r * Math.cos(a);
      y = city[1] + r * Math.sin(a);
    } else if (spawn === 'spiral') {
      const t = Math.sqrt(x);
      const arm = (i % 3) / 3;
      const a = (arm + t * 1.1) * 2 * Math.PI + (y - 0.5) * 0.5;
      x = 0.5 + 0.46 * t * Math.cos(a);
      y = 0.5 + 0.46 * t * Math.sin(a);
      heading = a + Math.PI * 0.6;
    }
    agents[i * 4] = wrap(x);
    agents[i * 4 + 1] = wrap(y);
    agents[i * 4 + 2] = heading;
  }
  return agents;
}
