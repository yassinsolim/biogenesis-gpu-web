import * as grayScott from './grayScott';
import * as lenia from './lenia';
import * as particleLife from './particleLife';
import * as physarum from './physarum';
import type { EngineId, ParamSpec, Preset } from './types';

export interface Exhibit {
  id: EngineId;
  name: string;
  subtitle: string;
  presets: readonly Preset[];
  params: readonly ParamSpec[];
  /** The two things a pointer can do on the plate. */
  tools: readonly [string, string];
  toolHint: string;
  /** Steps per 1/60 s at normal speed. */
  pace: number;
  /** Selectable population sizes. Grids have none. */
  counts: readonly number[];
  unit: 'Agents' | 'Cells' | 'Particles';
}

export const EXHIBITS: readonly Exhibit[] = [
  {
    id: 'physarum',
    name: 'Physarum',
    subtitle: 'Slime-mold transport networks',
    presets: physarum.PRESETS,
    params: physarum.PARAMS,
    tools: ['Add food', 'Remove food'],
    toolHint: 'Click the plate to place or remove a food source.',
    pace: 1,
    counts: physarum.COUNTS,
    unit: 'Agents',
  },
  {
    id: 'lenia',
    name: 'Lenia',
    subtitle: 'Continuous cellular automata',
    presets: lenia.PRESETS,
    params: lenia.PARAMS,
    tools: ['Stamp organism', 'Erase'],
    toolHint: 'Click to release another organism. Drag to erase.',
    pace: 0.75,
    counts: [],
    unit: 'Cells',
  },
  {
    id: 'grayscott',
    name: 'Gray-Scott',
    subtitle: 'Reaction-diffusion morphogenesis',
    presets: grayScott.PRESETS,
    params: grayScott.PARAMS,
    tools: ['Add chemical V', 'Wash away'],
    toolHint: 'Drag across the plate to paint with a chemical.',
    pace: 16,
    counts: [],
    unit: 'Cells',
  },
  {
    id: 'particles',
    name: 'Particle Life',
    subtitle: 'Six species, lopsided forces',
    presets: particleLife.PRESETS,
    params: particleLife.PARAMS,
    tools: ['Attract', 'Repel'],
    toolHint: 'Hold on the plate to pull particles in or push them away.',
    pace: 1,
    counts: particleLife.COUNTS,
    unit: 'Particles',
  },
];

export const exhibit = (id: EngineId): Exhibit => EXHIBITS.find((e) => e.id === id)!;
