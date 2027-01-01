import type { Point } from '../models/types';
import type { Target } from '../render/gl';
import type { Theme } from '../render/themes';
import type { LabState } from '../state';

/** A pointer movement on the plate, in plate coordinates. */
export interface Stroke {
  from: Point;
  to: Point;
  /** Index into the exhibit's two tools. */
  tool: number;
  phase: 'down' | 'move' | 'up';
}

/** How the renderer lights a scalar field. */
export interface FieldLook {
  relief: number;
  glow: number;
  /** Markers drawn on top, as x, y pairs. */
  nodes: Float32Array;
}

export interface Engine {
  /** Agents, cells or particles being simulated. */
  readonly population: number;
  readonly steps: number;
  /** `null` for engines that paint coloured points instead of a scalar field. */
  readonly look: FieldLook | null;
  /** Starts over. `count` is the population for engines that let it vary. */
  load(state: LabState, count: number): void;
  /** Takes over changed settings without restarting. */
  update(state: LabState): void;
  step(): void;
  clear(): void;
  stroke(stroke: Stroke): void;
  /** Fields write (colormap index, halo index) from 0 to 1. Point engines write light to add up. */
  paint(target: Target, theme: Theme): void;
  /** The raw simulation state. Used by the browser tests to compare the GPU with the CPU models. */
  read(): Float32Array;
}

export const NO_NODES = new Float32Array(0);
