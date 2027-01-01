export type EngineId = 'physarum' | 'lenia' | 'grayscott' | 'particles';

export type Params = Record<string, number>;

export interface ParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface Preset {
  id: string;
  name: string;
  /** What to look for, shown under the exhibit title. */
  note: string;
  params: Params;
}

/** A point on the plate. Both axes run from 0 to 1 and y points up. */
export type Point = readonly [x: number, y: number];
