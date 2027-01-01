import { describe, expect, it } from 'vitest';
import { EXHIBITS } from '../models/catalog';
import { MAX_FOOD } from '../models/physarum';
import { activity, entropy } from '../models/stats';
import { decodeState, encodeState, presetState } from '../state';

const ALL = EXHIBITS.flatMap((e) => e.presets.map((p) => ({ engine: e.id, preset: p.id })));

describe('presets', () => {
  it.each(EXHIBITS)('$name lists settings that its sliders can show', ({ presets, params }) => {
    expect(new Set(presets.map((p) => p.id)).size).toBe(presets.length);
    for (const preset of presets) {
      expect(Object.keys(preset.params).sort()).toEqual(params.map((p) => p.key).sort());
      for (const { key, min, max } of params) {
        expect(preset.params[key]).toBeGreaterThanOrEqual(min);
        expect(preset.params[key]).toBeLessThanOrEqual(max);
      }
    }
  });
});

describe('shared links', () => {
  it.each(ALL)('$engine/$preset survives a round trip', ({ engine, preset }) => {
    const state = presetState(engine, preset);
    expect(decodeState(`#${encodeState(state)}`)).toEqual(state);
  });

  it('keeps every change', () => {
    const particles = presetState('particles', 'chains');
    Object.assign(particles, { speed: 0.25, seed: 987654, count: 4096, theme: 'thermal' });
    particles.params.radius = 0.095;
    particles.matrix = particles.matrix.map((_, i) => (i - 18) / 25);
    expect(decodeState(encodeState(particles))).toEqual(particles);

    const physarum = presetState('physarum', 'web');
    physarum.food = [[0.123, 0.9], [0, 1]];
    expect(decodeState(encodeState(physarum))).toEqual(physarum);
    const cleared = { ...presetState('physarum', 'rail'), food: [] };
    expect(decodeState(encodeState(cleared))).toEqual(cleared);
  });

  it('rejects unknown exhibits and repairs bad values', () => {
    expect(decodeState('')).toBeNull();
    expect(decodeState('#e=volcano')).toBeNull();
    const clean = presetState('particles');
    expect(decodeState('#e=particles&p=nope&c=pink&x=99&n=7&s=abc&p.radius=&p.core=NaN&m=1.2.3')).toEqual(clean);
    expect(decodeState('#e=grayscott&p.feed=5')!.params.feed).toBe(0.08);
    expect(decodeState(`#e=physarum&f=${'500.500_'.repeat(500)}`)!.food).toHaveLength(MAX_FOOD);
    expect(decodeState('#e=physarum&f=9000.5_x.y')!.food).toEqual([[1, 0.005]]);
  });
});

describe('statistics', () => {
  it('measures entropy from flat to uniform', () => {
    expect(entropy(new Float32Array(64).fill(0.4))).toBe(0);
    expect(entropy(Float32Array.from({ length: 320 }, (_, i) => i / 320))).toBeCloseTo(1, 10);
    expect(entropy(Float32Array.from([-1, 2]))).toBeCloseTo(0.2, 10);
  });

  it('counts only visible changes', () => {
    expect(activity(Float32Array.from([0, 0, 0, 0]), Float32Array.from([0, 0.01, 0.5, 1]))).toBe(0.5);
    expect(activity(new Float32Array(0), new Float32Array(4))).toBe(0);
  });
});
