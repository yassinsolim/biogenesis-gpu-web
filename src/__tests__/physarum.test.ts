import { describe, expect, it } from 'vitest';
import { depositFor, diffuseTrail, GRID, MAX_FOOD, MAX_TRAIL, MEAN_TRAIL, PRESETS, seedAgents, steer } from '../models/physarum';
import { createRng } from '../models/rng';

describe('Physarum steering', () => {
  it.each([
    ['front is best', 1, 3, 2, 0],
    ['all equal', 1, 1, 1, 0],
    ['left is best', 3, 2, 1, 1],
    ['right is best', 1, 2, 3, -1],
    ['front ties with the better side', 1, 3, 3, 0],
  ])('%s', (_, left, front, right, turn) => {
    expect(steer(left, front, right, 0.2)).toBe(turn);
    expect(steer(left, front, right, 0.8)).toBe(turn);
  });

  it('picks a side at random when the front is worst', () => {
    expect(steer(3, 1, 2, 0.2)).toBe(1);
    expect(steer(3, 1, 2, 0.8)).toBe(-1);
  });
});

describe('Physarum trail', () => {
  const size = 16;
  const sum = (a: Float32Array) => a.reduce((s, v) => s + v, 0);

  it('spreads to the neighbours across the edges and loses exactly the decay rate', () => {
    const trail = new Float32Array(size * size);
    trail[0] = 9;
    const out = new Float32Array(size * size);
    diffuseTrail(trail, out, size, 0.1);
    expect(sum(out)).toBeCloseTo(8.1, 4);
    expect(out[size * size - 1]).toBeCloseTo(0.9, 5);
    expect(out[2]).toBe(0);
  });

  it('stays between 0 and the limit', () => {
    const trail = new Float32Array(size * size).fill(1000);
    const out = new Float32Array(size * size);
    diffuseTrail(trail, out, size, 0.01);
    expect(Math.max(...out)).toBe(MAX_TRAIL);
    diffuseTrail(new Float32Array(size * size), out, size, 0.3);
    expect(Math.max(...out)).toBe(0);
  });

  it.each([0.01, 0.06, 0.3])('settles at the same mean for decay %f', (decay) => {
    let a = new Float32Array(size * size);
    let b = new Float32Array(size * size);
    const agents = 64;
    const deposit = depositFor(agents, size * size, decay);
    for (let step = 0; step < 1500; step++) {
      diffuseTrail(a, b, size, decay);
      [a, b] = [b, a];
      for (let i = 0; i < agents; i++) a[i * 4]! += deposit;
    }
    expect(sum(a) / a.length).toBeCloseTo(MEAN_TRAIL, 2);
  });
});

describe('Physarum presets', () => {
  it.each(PRESETS)('$name starts on the plate', (preset) => {
    expect(preset.food.length).toBeLessThanOrEqual(MAX_FOOD);
    expect(preset.food.flat().every((v) => v > 0.02 && v < 0.98)).toBe(true);
    const agents = seedAgents(3000, preset, createRng(1));
    for (let i = 0; i < agents.length; i += 4) {
      expect(agents[i]! >= 0 && agents[i]! < GRID && agents[i + 1]! >= 0 && agents[i + 1]! < GRID).toBe(true);
      expect(Number.isFinite(agents[i + 2]!)).toBe(true);
    }
  });
});
