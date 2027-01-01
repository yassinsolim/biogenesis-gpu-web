import { describe, expect, it } from 'vitest';
import { growth, kernelTaps, PRESETS, ringKernel, rotateOrganism, seedLenia, stampPatch, stepLenia } from '../models/lenia';
import { ORGANISMS } from '../models/organisms';
import { createRng } from '../models/rng';

const mass = (a: Float32Array) => a.reduce((s, v) => s + v, 0);

describe('Lenia kernel', () => {
  it.each(PRESETS)('$name has weights that add up to 1', ({ radius, rings }) => {
    const { weights } = ringKernel(radius, rings);
    expect(weights.reduce((s, w) => s + w, 0)).toBeCloseTo(1, 12);
    expect(weights.every((w) => w >= 0)).toBe(true);
  });

  it('peaks halfway out for one ring', () => {
    const { weights } = ringKernel(20, [1]);
    const along = Array.from({ length: 21 }, (_, x) => weights[20 * 41 + 20 + x]!);
    expect(along.indexOf(Math.max(...along))).toBe(10);
  });

  it('covers the whole kernel with the rotated quadrant that the shader uses', () => {
    const { taps, centre } = kernelTaps(ringKernel(13, [1]));
    let sum = centre;
    const seen = new Set(['0,0']);
    for (let i = 0; i < taps.length; i += 4) {
      const [x, y, w] = [taps[i]!, taps[i + 1]!, taps[i + 2]!];
      sum += 4 * w;
      for (const [a, b] of [[x, y], [-y, x], [-x, -y], [y, -x]]) seen.add(`${a! + 0},${b! + 0}`);
    }
    expect(sum).toBeCloseTo(1, 6);
    expect(seen.size).toBe(taps.length + 1);
  });
});

describe('Lenia growth', () => {
  it('is highest at u = mu and falls towards -1 on both sides', () => {
    expect(growth(0.15, 0.15, 0.015)).toBe(1);
    expect(growth(0.17, 0.15, 0.015)).toBeCloseTo(growth(0.13, 0.15, 0.015), 10);
    expect(growth(0.17, 0.15, 0.015)).toBeLessThan(1);
    expect(growth(0, 0.15, 0.015)).toBeCloseTo(-1, 10);
  });
});

describe('Lenia organisms', () => {
  const grow = (id: keyof typeof ORGANISMS, size: number, steps: number) => {
    const p = PRESETS.find((x) => x.organism === id)!;
    const kernel = ringKernel(p.radius, p.rings);
    let a = new Float32Array(size * size);
    let b = new Float32Array(size * size);
    stampPatch(a, size, rotateOrganism(ORGANISMS[id], 0), [0.5, 0.5]);
    const start = a.slice();
    for (let i = 0; i < steps; i++) {
      stepLenia(a, b, size, kernel, p.params.mu!, p.params.sigma!, p.params.dt!);
      [a, b] = [b, a];
    }
    return { start, end: a };
  };
  /** Centre of mass on a wrapping axis, in cells. */
  const centre = (a: Float32Array, size: number, axis: 0 | 1) => {
    let c = 0;
    let s = 0;
    a.forEach((v, i) => {
      const t = ((axis === 0 ? i % size : Math.floor(i / size)) / size) * 2 * Math.PI;
      c += v * Math.cos(t);
      s += v * Math.sin(t);
    });
    return (Math.atan2(s, c) / (2 * Math.PI)) * size;
  };

  it.each(['orbium', 'scutium'] as const)('%s glides without losing its body', (id) => {
    const size = 96;
    const { start, end } = grow(id, size, 60);
    expect(mass(end) / mass(start)).toBeGreaterThan(0.9);
    expect(mass(end) / mass(start)).toBeLessThan(1.1);
    const gap = [0, 1].map((axis) => {
      const d = centre(end, size, axis as 0 | 1) - centre(start, size, axis as 0 | 1);
      return d - size * Math.round(d / size);
    });
    expect(Math.hypot(gap[0]!, gap[1]!)).toBeGreaterThan(15);
  });

  it('keeps its mass when it is rotated', () => {
    const at = (angle: number) => mass(rotateOrganism(ORGANISMS.orbium, angle).cells);
    expect(at(0.7) / at(0)).toBeCloseTo(1, 1);
  });

  it('seeds every colony inside [0, 1]', () => {
    for (const p of PRESETS) {
      const field = seedLenia(256, p, createRng(5));
      expect(mass(field)).toBeGreaterThan(300);
      expect(field.every((v) => v >= 0 && v <= 1)).toBe(true);
    }
  });
});
