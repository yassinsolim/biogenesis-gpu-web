import { expect, test as base, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXHIBITS } from '../src/models/catalog';
import { DROP, GRID as GS_GRID, PHASE, stepGrayScott } from '../src/models/grayScott';
import { GRID as LENIA_GRID, PRESETS as LENIA, ringKernel, stepLenia } from '../src/models/lenia';
import { stepParticles, type ForceSettings } from '../src/models/particleLife';
import type { EngineId } from '../src/models/types';
import { THEMES } from '../src/render/themes';

const SHOTS = process.env.SHOT_DIR ?? 'test-results/shots';
mkdirSync(SHOTS, { recursive: true });

/** Every test fails on a console error or warning, an uncaught exception or a failed request. */
const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (m) => {
        // The browser reports slow read-backs, which these tests cause on purpose, and software WebGL.
        if (/GPU stall due to ReadPixels|Automatic fallback to software WebGL/.test(m.text())) return;
        if (m.type() === 'error' || m.type() === 'warning') problems.push(`console ${m.type()}: ${m.text()}`);
      });
      page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
      page.on('requestfailed', (r) => {
        // Chromium reports a finished blob download as an aborted request.
        if (!r.url().startsWith('blob:')) problems.push(`request failed: ${r.url()}`);
      });
      page.on('response', (r) => {
        if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

async function open(page: Page, hash = ''): Promise<void> {
  await page.goto(`./${hash}`);
  await page.waitForFunction(() => window.biogenesis !== undefined && window.biogenesis.engine.steps > 0);
}

/** Waits for a number of simulation steps, however slow the machine is. */
async function simulate(page: Page, steps: number): Promise<void> {
  const start = await page.evaluate(() => window.biogenesis!.engine.steps);
  await page.waitForFunction((n) => window.biogenesis!.engine.steps >= n, start + steps, { timeout: 0 });
}

/** The plate at 64 × 64, drawn by the same code as the export. */
const picture = (page: Page) =>
  page.evaluate(async () => {
    const app = window.biogenesis!;
    await new Promise(requestAnimationFrame);
    app.frame(performance.now());
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(document.querySelector<HTMLCanvasElement>('#view')!, 0, 0, 64, 64);
    return [...ctx.getImageData(0, 0, 64, 64).data];
  });

const difference = (a: number[], b: number[]) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]!) > 12 ? 1 : 0), 0);
const colors = (a: number[]) => {
  const seen = new Set<number>();
  for (let i = 0; i < a.length; i += 4) seen.add(((a[i]! >> 4) << 8) | ((a[i + 1]! >> 4) << 4) | (a[i + 2]! >> 4));
  return seen.size;
};
const state = (page: Page) => page.evaluate(() => [...window.biogenesis!.engine.read()]);

async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const b = (await page.locator('#view').boundingBox())!;
  return [b.x + x * b.width, b.y + (1 - y) * b.height];
}

const STEPS: Record<EngineId, number> = { physarum: 120, lenia: 40, grayscott: 400, particles: 60 };

for (const exhibit of EXHIBITS) {
  for (const preset of exhibit.presets) {
    test(`${exhibit.name}: ${preset.name} draws a moving picture`, async ({ page }) => {
      await open(page);
      await button(page, exhibit.name).click();
      await button(page, preset.name).click();
      await expect(button(page, preset.name)).toHaveAttribute('aria-pressed', 'true');
      await simulate(page, STEPS[exhibit.id]);
      const before = await picture(page);
      await simulate(page, STEPS[exhibit.id]);
      const after = await picture(page);
      expect(colors(after)).toBeGreaterThan(8);
      expect(difference(before, after)).toBeGreaterThan(40);
      expect((await state(page)).every(Number.isFinite)).toBe(true);

      if (!(await page.evaluate(() => window.biogenesis!.software))) {
        await page.waitForTimeout(9000);
        const late = await picture(page);
        expect(colors(late), 'the pattern is still alive').toBeGreaterThan(8);
      }
      await shot(page, `${exhibit.id}-${preset.id}`);
    });
  }
}

test('the four exhibits look different from each other', async ({ page }) => {
  await open(page, '#e=physarum&c=abyss');
  const seen: number[][] = [];
  for (const { id, name } of EXHIBITS) {
    await button(page, name).click();
    await simulate(page, STEPS[id]);
    const now = await picture(page);
    for (const other of seen) expect(difference(now, other)).toBeGreaterThan(400);
    seen.push(now);
  }
});

test.describe('the GPU follows the models', () => {
  /** Runs `steps` on the GPU from the preset's first state. */
  const run = (page: Page, steps: number) =>
    page.evaluate((n) => {
      const app = window.biogenesis!;
      app.setPaused(true);
      app.openPreset(app.state.engine, app.state.preset);
      const start = [...app.engine.read()];
      for (let i = 0; i < n; i++) app.engine.step();
      return { start, end: [...app.engine.read()], params: app.state.params, matrix: app.state.matrix };
    }, steps);
  const channel = (a: number[], stride: number, offset: number) => Float32Array.from({ length: a.length / stride }, (_, i) => a[i * stride + offset]!);
  const worst = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i]!)), 0);

  test('Gray-Scott', async ({ page }) => {
    await open(page, '#e=grayscott&p=coral');
    const r = await run(page, 20);
    let [u, v] = [channel(r.start, 2, 0), channel(r.start, 2, 1)];
    let [nextU, nextV] = [new Float32Array(u.length), new Float32Array(v.length)];
    for (let i = 0; i < 20; i++) {
      stepGrayScott(u, v, nextU, nextV, GS_GRID, r.params.feed!, r.params.kill!);
      [u, nextU, v, nextV] = [nextU, u, nextV, v];
    }
    expect(worst(u, channel(r.end, 2, 0))).toBeLessThan(1e-4);
    expect(worst(v, channel(r.end, 2, 1))).toBeLessThan(1e-4);
  });

  test('Lenia', async ({ page }) => {
    await open(page, '#e=lenia&p=scutium');
    const r = await run(page, 3);
    const preset = LENIA.find((p) => p.id === 'scutium')!;
    const kernel = ringKernel(preset.radius, preset.rings);
    let a = channel(r.start, 2, 0);
    let b = new Float32Array(a.length);
    for (let i = 0; i < 3; i++) {
      stepLenia(a, b, LENIA_GRID, kernel, r.params.mu!, r.params.sigma!, r.params.dt!);
      [a, b] = [b, a];
    }
    expect(worst(a, channel(r.end, 2, 0))).toBeLessThan(1e-3);
  });

  test('Gemium replicates', async ({ page }) => {
    await open(page, '#e=lenia&p=gemium');
    test.skip(await page.evaluate(() => window.biogenesis!.software), 'needs thousands of steps');
    const r = await run(page, 2000);
    const mass = (a: number[]) => channel(a, 2, 0).reduce((s, v) => s + v, 0);
    expect(mass(r.end)).toBeGreaterThan(4 * mass(r.start));
  });

  test('Particle Life', async ({ page }) => {
    await open(page, '#e=particles&p=organelles&n=2048');
    const r = await run(page, 3);
    let a = new Float32Array(r.start);
    let b = new Float32Array(a.length);
    for (let i = 0; i < 3; i++) {
      stepParticles(a, b, r.matrix, r.params as unknown as ForceSettings);
      [a, b] = [b, a];
    }
    expect(worst(a, new Float32Array(r.end))).toBeLessThan(2e-3);
  });

  test('Physarum keeps its trail within bounds', async ({ page }) => {
    await open(page, '#e=physarum&p=rail&n=65536');
    const r = await run(page, 250);
    const trail = channel(r.end, 4, 0);
    expect(Math.min(...trail.filter((_, i) => i % 7 === 0))).toBeGreaterThanOrEqual(0);
    // The deposit is scaled so that the average approaches 0.25.
    expect(trail.reduce((s, v) => s + v, 0) / trail.length).toBeCloseTo(0.25, 1);
  });
});

test('pointer tools change each plate', async ({ page }) => {
  await open(page, '#e=physarum&p=web');
  await page.mouse.click(...(await at(page, 0.3, 0.7)));
  await page.mouse.click(...(await at(page, 0.7, 0.3)));
  const food = () => page.evaluate(() => window.biogenesis!.state.food);
  expect(await food()).toHaveLength(2);
  expect((await food())[0]![1]).toBeCloseTo(0.7, 1);
  await button(page, 'Remove food').click();
  await page.mouse.click(...(await at(page, 0.3, 0.7)));
  expect(await food()).toHaveLength(1);

  await button(page, 'Lenia').click();
  await button(page, 'Pause').click();
  await button(page, 'Clear').click();
  const mass = async (stride: number, offset: number) => (await state(page)).reduce((s, v, i) => s + (i % stride === offset ? v : 0), 0);
  expect(await mass(2, 0)).toBe(0);
  await page.mouse.click(...(await at(page, 0.5, 0.5)));
  const stamped = await mass(2, 0);
  expect(stamped).toBeGreaterThan(50);
  await button(page, 'Erase').click();
  await page.mouse.click(...(await at(page, 0.5, 0.5)));
  expect(await mass(2, 0)).toBeLessThan(stamped * 0.6);

  await button(page, 'Gray-Scott').click();
  await button(page, 'Clear').click();
  expect(await mass(2, 1)).toBe(0);
  await page.mouse.move(...(await at(page, 0.2, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 0.8, 0.6)), { steps: 3 });
  await page.mouse.up();
  const painted = await mass(2, 1);
  // A stroke 0.6 wide with a radius of 14 cells, without gaps between the pointer events.
  expect(painted).toBeGreaterThan(0.6 * 512 * 28 * DROP.v * 0.9);
  await button(page, 'Play').click();
  await simulate(page, 300);
  await shot(page, 'tool-gray-scott-paint');

  await button(page, 'Particle Life').click();
  const near = async () => {
    const s = await state(page);
    let n = 0;
    for (let i = 0; i < s.length; i += 4) if (Math.hypot(s[i]! - 0.5, s[i + 1]! - 0.5) < 0.12) n++;
    return n;
  };
  const before = await near();
  await page.mouse.move(...(await at(page, 0.5, 0.5)));
  await page.mouse.down();
  await simulate(page, 90);
  const held = await near();
  await shot(page, 'tool-particles-attract');
  await page.mouse.up();
  expect(held).toBeGreaterThan(before * 1.3);
  await button(page, 'Repel').click();
  await page.mouse.down();
  // Large clusters take longer to push away when there are few particles.
  await expect.poll(near, { timeout: 60_000 }).toBeLessThan(held * 0.5);
  await page.mouse.up();
});

test('the force matrix responds to clicks, drags, keys and Mutate Matrix', async ({ page }) => {
  await open(page, '#e=particles&p=chains');
  const cell = page.getByRole('slider', { name: 'Force of species 1 towards species 4' });
  await expect(cell).toHaveText('−0.7');
  await cell.click();
  await expect(cell).toHaveText('−0.2');
  const box = (await cell.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y - 200, { steps: 4 });
  await page.mouse.up();
  await expect(cell).toHaveText('1.0');
  await cell.press('ArrowDown');
  await expect(cell).toHaveText('0.9');
  const before = await page.evaluate(() => [...window.biogenesis!.state.matrix]);
  await button(page, 'Mutate Matrix').click();
  const after = await page.evaluate(() => [...window.biogenesis!.state.matrix]);
  expect(after.filter((v, i) => v !== before[i]).length).toBeGreaterThan(25);
  await simulate(page, 60);
  await shot(page, 'matrix-mutated');
});

test('the phase map draws itself and sets feed and kill', async ({ page }) => {
  await open(page, '#e=grayscott');
  await simulate(page, 600);
  const map = page.locator('#phase-map');
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.5);
  const params = await page.evaluate(() => window.biogenesis!.state.params);
  expect(params.kill).toBeCloseTo(PHASE.kMin + 0.75 * (PHASE.kMax - PHASE.kMin), 3);
  expect(params.feed).toBeCloseTo(0.5 * PHASE.fMax, 3);
  await expect(page.locator('#params output').first()).toHaveText(params.feed!.toFixed(4));
  const shades = await map.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    return new Set(Array.from({ length: d.length / 4 }, (_, i) => d[i * 4]! >> 4)).size;
  });
  expect(shades).toBeGreaterThan(6);
});

test('colormaps, time controls and links', async ({ page }) => {
  await open(page, '#e=lenia&p=petals');
  await simulate(page, 10);
  await button(page, 'Pause').click();
  const seen: number[][] = [];
  for (const theme of THEMES) {
    await button(page, theme.name).click();
    const now = await picture(page);
    for (const other of seen) expect(difference(now, other)).toBeGreaterThan(400);
    seen.push(now);
    await shot(page, `colormap-${theme.id}`);
  }
  const steps = () => page.evaluate(() => window.biogenesis!.engine.steps);
  const paused = await steps();
  await page.waitForTimeout(300);
  expect(await steps()).toBe(paused);
  await button(page, 'Step').click();
  expect(await steps()).toBe(paused + 1);

  await button(page, '2×').click();
  await page.getByLabel('Growth width σ').fill('0.03');
  await expect.poll(() => page.url()).toContain('p.sigma=0.03');
  const url = page.url();
  await page.goto('about:blank');
  await page.goto(url);
  await expect(button(page, 'Symbiotic Petals')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Thermal Infrared')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, '2×')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.biogenesis!.state.params.sigma)).toBe(0.03);
});

test('exports a 4096 pixel PNG', async ({ page }) => {
  await open(page, '#e=physarum&p=rail');
  await simulate(page, 200);
  const download = page.waitForEvent('download');
  await button(page, 'Export 4K PNG').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('biogenesis-physarum-rail-4096.png');
  const path = join(SHOTS, 'export-4k.png');
  await file.saveAs(path);
  const png = readFileSync(path);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([4096, 4096]);
  expect(png.length).toBeGreaterThan(500_000);
});

test('runs at 60 FPS on a GPU', async ({ page }) => {
  await open(page);
  test.skip(await page.evaluate(() => window.biogenesis!.software), 'WebGL runs in software');
  for (const { name } of EXHIBITS) {
    await button(page, name).click();
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => window.biogenesis!.stats.fps), name).toBeGreaterThan(57);
  }
});

test('fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '#e=particles');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await simulate(page, 60);
  await page.screenshot({ path: join(SHOTS, 'phone.png'), fullPage: true });
});
