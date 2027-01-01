import { EXHIBITS, exhibit } from './models/catalog';
import { PRESETS as PARTICLE_PRESETS, SPECIES } from './models/particleLife';
import { MAX_FOOD, PRESETS as PHYSARUM_PRESETS } from './models/physarum';
import type { EngineId, Params, Point } from './models/types';
import { THEMES, type ThemeId } from './render/themes';

export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

/** Everything a shared link restores. Painted cells are not part of it. */
export interface LabState {
  engine: EngineId;
  preset: string;
  theme: ThemeId;
  speed: number;
  seed: number;
  /** Agents or particles. 0 picks a size that suits the device. */
  count: number;
  params: Params;
  matrix: number[];
  food: Point[];
}

const DEFAULT_THEMES: Record<EngineId, ThemeId> = {
  physarum: 'gold',
  lenia: 'abyss',
  grayscott: 'solar',
  particles: 'microscope',
};

export function presetState(engine: EngineId, presetId?: string): LabState {
  const { presets } = exhibit(engine);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0]!;
  return {
    engine,
    preset: preset.id,
    theme: DEFAULT_THEMES[engine],
    speed: 1,
    seed: 1,
    count: 0,
    params: { ...preset.params },
    matrix: [...(PARTICLE_PRESETS.find((p) => engine === 'particles' && p.id === preset.id) ?? PARTICLE_PRESETS[0]!).matrix],
    food: [...(PHYSARUM_PRESETS.find((p) => engine === 'physarum' && p.id === preset.id)?.food ?? [])],
  };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Writes only what differs from the preset, so most links stay short. */
export function encodeState(state: LabState): string {
  const base = presetState(state.engine, state.preset);
  const q = new URLSearchParams({ e: state.engine, p: state.preset, c: state.theme, s: String(state.seed) });
  if (state.speed !== 1) q.set('x', String(state.speed));
  if (state.count) q.set('n', String(state.count));
  for (const { key } of exhibit(state.engine).params) {
    if (state.params[key] !== base.params[key]) q.set(`p.${key}`, String(state.params[key]));
  }
  if (state.engine === 'particles' && !same(state.matrix, base.matrix)) {
    q.set('m', state.matrix.map((v) => Math.round(v * 100)).join('.'));
  }
  const food = state.food.map(([x, y]) => `${Math.round(x * 1000)}.${Math.round(y * 1000)}`).join('_');
  const baseFood = base.food.map(([x, y]) => `${Math.round(x * 1000)}.${Math.round(y * 1000)}`).join('_');
  if (state.engine === 'physarum' && food !== baseFood) q.set('f', food);
  return q.toString();
}

/** Reads a link made by `encodeState`. Missing, unknown or out-of-range values fall back to valid ones. */
export function decodeState(hash: string): LabState | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const engine = EXHIBITS.find((e) => e.id === q.get('e'));
  if (!engine) return null;
  const state = presetState(engine.id, q.get('p') ?? undefined);
  const number = (key: string): number | null => {
    const text = q.get(key);
    const value = Number(text);
    return text === null || text.trim() === '' || !Number.isFinite(value) ? null : value;
  };

  state.theme = THEMES.find((t) => t.id === q.get('c'))?.id ?? state.theme;
  state.speed = SPEEDS.find((s) => s === number('x')) ?? 1;
  state.seed = clamp(Math.floor(number('s') ?? 1), 0, 0xffffffff);
  state.count = engine.counts.find((n) => n === number('n')) ?? 0;
  for (const { key, min, max } of engine.params) {
    const value = number(`p.${key}`);
    if (value !== null) state.params[key] = clamp(value, min, max);
  }
  const matrix = (q.get('m') ?? '').split('.').map(Number);
  if (matrix.length === SPECIES * SPECIES && matrix.every(Number.isFinite)) {
    state.matrix = matrix.map((v) => clamp(v / 100, -1, 1));
  }
  const food = q.get('f');
  if (engine.id === 'physarum' && food !== null) {
    state.food = food
      .split('_')
      .filter((s) => /^\d+\.\d+$/.test(s))
      .slice(0, MAX_FOOD)
      .map((s) => s.split('.').map((n) => clamp(Number(n) / 1000, 0, 1)) as unknown as Point);
  }
  return state;
}
