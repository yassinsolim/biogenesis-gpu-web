import { describe, expect, it } from 'vitest';
import { mutateMatrix, pairForce, PRESETS, radiusScale, seedParticles, SPECIES, stepParticles, wrapDelta, type ForceSettings } from '../models/particleLife';
import { createRng } from '../models/rng';

const SETTINGS: ForceSettings = { radius: 0.01, core: 0.3, strength: 10, damping: 0.2 };
const matrix = (set: Record<number, number>) => Array.from({ length: SPECIES * SPECIES }, (_, i) => set[i] ?? 0);

/** Two particles, species 0 and 1, `gap` interaction radii apart. Returns their velocities along x. */
function pair(gap: number, forces: number[], x = 0.5): [number, number, Float32Array] {
  const state = new Float32Array(8);
  state.set([x, 0.5, 0, 0]);
  state.set([(x + gap * SETTINGS.radius * radiusScale(2)) % 1, 0.5, 0, 0], 4);
  const out = new Float32Array(8);
  stepParticles(state, out, forces, SETTINGS);
  return [out[2]!, out[6]!, out];
}

describe('particle force', () => {
  it('repels in the core, peaks between core and edge, and ends at the radius', () => {
    expect(pairForce(0, 1, 0.3)).toBe(-1);
    expect(pairForce(0.3, 1, 0.3)).toBeCloseTo(0, 10);
    expect(pairForce(0.65, 0.8, 0.3)).toBeCloseTo(0.8, 10);
    expect(pairForce(0.65, -0.8, 0.3)).toBeCloseTo(-0.8, 10);
    expect(pairForce(0.99999, 1, 0.3)).toBeCloseTo(0, 3);
    expect(pairForce(1, 1, 0.3)).toBe(0);
  });

  it('pushes both apart in the core, whatever the matrix says', () => {
    const [a, b] = pair(0.1, matrix({ 1: 1, 6: 1 }));
    expect(a).toBeLessThan(0);
    expect(b).toBeCloseTo(-a, 4);
  });

  it('is symmetric for equal entries', () => {
    const [a, b] = pair(0.65, matrix({ 1: 0.5, 6: 0.5 }));
    expect(a).toBeGreaterThan(0);
    expect(b).toBeCloseTo(-a, 4);
  });

  it('lets a predator chase prey that flees', () => {
    const [predator, prey] = pair(0.65, matrix({ 1: 1, 6: -1 }));
    expect(predator).toBeGreaterThan(0);
    expect(prey).toBeCloseTo(predator, 4);
  });

  it('acts across the edge of the plate', () => {
    expect(wrapDelta(0.95, 0.05)).toBeCloseTo(0.1, 10);
    expect(wrapDelta(0.05, 0.95)).toBeCloseTo(-0.1, 10);
    const [a, , out] = pair(0.65, matrix({ 1: 1 }), 0.999);
    expect(a).toBeGreaterThan(0);
    expect(out[4]).toBeLessThan(0.5);
  });
});

describe('particle presets', () => {
  it.each(PRESETS)('$name runs without bad numbers and stays on the plate', (preset) => {
    let a = seedParticles(360, preset.spawn, createRng(2));
    let b: Float32Array = new Float32Array(a.length);
    for (let i = 0; i < 150; i++) {
      stepParticles(a, b, preset.matrix, preset.params as unknown as ForceSettings);
      [a, b] = [b, a];
    }
    expect(a.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < a.length; i += 4) expect(a[i]! >= 0 && a[i]! <= 1 && a[i + 1]! >= 0 && a[i + 1]! <= 1).toBe(true);
    expect(a.some((v, i) => i % 4 > 1 && Math.abs(v) > 1e-4)).toBe(true);
  });

  it('keeps coincident particles finite', () => {
    const state = new Float32Array(8).fill(0.5);
    const out = new Float32Array(8);
    stepParticles(state, out, matrix({}), SETTINGS);
    expect(out.every(Number.isFinite)).toBe(true);
  });

  it('mutates within range', () => {
    const before = matrix({ 0: 1, 1: -1 });
    const after = mutateMatrix(before, createRng(9));
    expect(after).toHaveLength(36);
    expect(after).not.toEqual(before);
    expect(after.every((v) => v >= -1 && v <= 1)).toBe(true);
  });
});
