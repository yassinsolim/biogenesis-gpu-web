import { describe, expect, it } from 'vitest';
import { PHASE, PRESETS, saddleNodeKill, seedGrayScott, stepGrayScott } from '../models/grayScott';
import { createRng } from '../models/rng';

const SIZE = 96;

function simulate(feed: number, kill: number, steps: number, drops = 4) {
  const seed = seedGrayScott(SIZE, drops, createRng(3));
  let u = seed.filter((_, i) => i % 2 === 0);
  let v = seed.filter((_, i) => i % 2 === 1);
  let nextU = new Float32Array(u.length);
  let nextV = new Float32Array(v.length);
  let min = Infinity;
  let max = -Infinity;
  const covered = () => v.reduce((n, x) => n + (x > 0.1 ? 1 : 0), 0) / v.length;
  const start = covered();
  for (let i = 0; i < steps; i++) {
    stepGrayScott(u, v, nextU, nextV, SIZE, feed, kill);
    [u, nextU, v, nextV] = [nextU, u, nextV, v];
    for (let k = 0; k < u.length; k++) {
      min = Math.min(min, u[k]!, v[k]!);
      max = Math.max(max, u[k]!, v[k]!);
    }
  }
  return { u, v, min, max, start, end: covered() };
}

describe('Gray-Scott', () => {
  it.each(PRESETS)('$name stays in [0, 1] without clamping and keeps a pattern', ({ params }) => {
    const r = simulate(params.feed!, params.kill!, 2500);
    expect(r.min).toBeGreaterThanOrEqual(0);
    expect(r.max).toBeLessThanOrEqual(1);
    expect(r.end).toBeGreaterThan(0.02);
    expect(Math.max(...r.v) - Math.min(...r.v)).toBeGreaterThan(0.1);
  });

  it('grows coral out of a few drops', () => {
    const r = simulate(0.0545, 0.062, 3000, 2);
    expect(r.end).toBeGreaterThan(3 * r.start);
  });

  it('barely needs the clamp of the shader in the corners of the phase map', () => {
    for (const feed of [PHASE.fMin, PHASE.fMax]) {
      for (const kill of [PHASE.kMin, PHASE.kMax]) {
        const r = simulate(feed, kill, 800);
        expect(r.min).toBeGreaterThan(-0.05);
        expect(r.max).toBeLessThanOrEqual(1);
      }
    }
  });

  it('leaves a plate of pure U unchanged', () => {
    const r = simulate(0.03, 0.06, 50, 0);
    expect(r.u.every((x) => Math.abs(x - 1) < 1e-6)).toBe(true);
    expect(r.v.every((x) => x === 0)).toBe(true);
  });

  it('places the saddle-node line where the second uniform state appears', () => {
    const feed = 0.04;
    const discriminant = (kill: number) => 1 - (4 * (feed + kill) ** 2) / feed;
    expect(discriminant(saddleNodeKill(feed))).toBeCloseTo(0, 10);
    expect(discriminant(saddleNodeKill(feed) - 0.002)).toBeGreaterThan(0);
  });
});
