import type { Engine, Stroke } from './engines/engine';
import { GrayScottEngine, PhaseMap } from './engines/grayScott';
import { LeniaEngine } from './engines/lenia';
import { ParticleLifeEngine } from './engines/particleLife';
import { PhysarumEngine } from './engines/physarum';
import { exhibit } from './models/catalog';
import { mutateMatrix, SPECIES } from './models/particleLife';
import { MAX_FOOD } from './models/physarum';
import { createRng } from './models/rng';
import { activity, entropy } from './models/stats';
import type { EngineId, Point } from './models/types';
import { Renderer } from './render/renderer';
import type { Gl } from './render/gl';
import { THEMES, type Theme, type ThemeId } from './render/themes';
import { presetState, type LabState } from './state';

const ENGINES: Record<EngineId, new (gl: Gl) => Engine> = {
  physarum: PhysarumEngine,
  lenia: LeniaEngine,
  grayscott: GrayScottEngine,
  particles: ParticleLifeEngine,
};

const FRAME_MS = 1000 / 60;
const SAMPLE_MS = 250;
/** Distance within which a click removes a food source. */
const FOOD_REACH = 0.05;
/** Least share of the normal pace when the GPU cannot keep up. */
const MIN_QUALITY = 0.2;

export interface Stats {
  fps: number;
  entropy: number;
  activity: number;
}

export class App {
  state: LabState;
  paused = false;
  tool = 0;
  readonly stats: Stats = { fps: 0, entropy: 0, activity: 0 };
  /** True when WebGL runs on the CPU. Sizes are then kept small. */
  readonly software: boolean;
  /** Called when the state changes in a way the controls have to show. */
  onChange: () => void = () => {};
  readonly phaseMap: PhaseMap;
  private readonly renderer: Renderer;
  private readonly engines = new Map<EngineId, Engine>();
  private readonly compact: boolean;
  private themeChosen = false;
  private budget = 0;
  private quality = 1;
  private lastFrame = 0;
  private frameMs = FRAME_MS;
  private nextSample = 0;
  private sample: Float32Array = new Float32Array(0);

  constructor(
    readonly gl: Gl,
    state: LabState | null,
  ) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    this.compact = this.software || matchMedia('(pointer: coarse)').matches;
    this.renderer = new Renderer(gl);
    this.phaseMap = new PhaseMap(gl);
    this.themeChosen = state !== null;
    this.state = state ?? presetState('physarum');
    this.reload();
  }

  get engine(): Engine {
    const { engine: id } = this.state;
    let engine = this.engines.get(id);
    if (!engine) {
      engine = new ENGINES[id](this.gl);
      this.engines.set(id, engine);
    }
    return engine;
  }

  get theme(): Theme {
    return THEMES.find((t) => t.id === this.state.theme)!;
  }

  /** Population to simulate: the chosen one, or one that suits the device. */
  private get count(): number {
    const { counts } = exhibit(this.state.engine);
    return this.state.count || (this.compact ? counts[0] : counts.at(-1)) || 0;
  }

  /** Starts the current state from its seed. */
  private reload(): void {
    this.engine.load(this.state, this.count);
    this.budget = 0;
    this.sample = new Float32Array(0);
  }

  private changed(): void {
    this.engine.update(this.state);
    this.onChange();
  }

  /** Replaces everything, for example with the contents of a link. */
  restore(state: LabState): void {
    this.state = state;
    this.themeChosen = true;
    this.tool = 0;
    this.reload();
    this.onChange();
  }

  openPreset(engine: EngineId, preset?: string): void {
    const previous = this.state;
    const next = presetState(engine, preset);
    next.speed = previous.speed;
    if (this.themeChosen) next.theme = previous.theme;
    if (engine === previous.engine) next.count = previous.count;
    else this.tool = 0;
    this.state = next;
    this.reload();
    this.onChange();
  }

  setTheme(theme: ThemeId): void {
    this.themeChosen = true;
    this.state.theme = theme;
    this.onChange();
  }

  setParam(key: string, value: number): void {
    const spec = exhibit(this.state.engine).params.find((p) => p.key === key)!;
    this.state.params[key] = Math.min(spec.max, Math.max(spec.min, value));
    this.changed();
  }

  setForce(index: number, value: number): void {
    this.state.matrix[index] = Math.round(Math.min(1, Math.max(-1, value)) * 100) / 100;
    this.changed();
  }

  mutate(): void {
    this.state.matrix = mutateMatrix(this.state.matrix, createRng(Math.floor(Math.random() * 2 ** 32)));
    this.changed();
  }

  setCount(count: number): void {
    this.state.count = count;
    this.reload();
    this.onChange();
  }

  setSpeed(speed: number): void {
    this.state.speed = speed;
    this.onChange();
  }

  setTool(tool: number): void {
    this.tool = tool;
    this.onChange();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.onChange();
  }

  stepOnce(): void {
    this.engine.step();
    this.setPaused(true);
  }

  reseed(): void {
    this.state.seed = Math.floor(Math.random() * 1_000_000);
    this.reload();
    this.onChange();
  }

  /** Empties the plate. Particles cannot be emptied, so their forces go to zero instead. */
  clear(): void {
    this.engine.clear();
    if (this.state.engine === 'physarum') this.state.food = [];
    if (this.state.engine === 'particles') this.state.matrix = new Array<number>(SPECIES * SPECIES).fill(0);
    this.changed();
  }

  stroke(stroke: Omit<Stroke, 'tool'>): void {
    if (this.state.engine !== 'physarum') this.engine.stroke({ ...stroke, tool: this.tool });
    else if (stroke.phase === 'down') this.editFood(stroke.to);
  }

  private editFood(at: Point): void {
    const { food } = this.state;
    if (this.tool === 0) {
      if (food.length < MAX_FOOD) food.push(at);
    } else {
      const distances = food.map(([x, y]) => Math.hypot(x - at[0], y - at[1]));
      const nearest = Math.min(...distances);
      if (nearest < FOOD_REACH) food.splice(distances.indexOf(nearest), 1);
    }
    this.changed();
  }

  frame(now: number): void {
    const elapsed = this.lastFrame ? now - this.lastFrame : FRAME_MS;
    this.lastFrame = now;
    // A hidden tab or a dialog leaves one very long frame. It says nothing about the GPU.
    if (elapsed < 1000) {
      this.frameMs += (elapsed - this.frameMs) * 0.08;
      if (this.frameMs > 24) this.quality = Math.max(MIN_QUALITY, this.quality * 0.96);
      else if (this.frameMs < 19) this.quality = Math.min(1, this.quality * 1.02);
    }
    this.stats.fps = 1000 / this.frameMs;

    if (!this.paused) {
      const pace = exhibit(this.state.engine).pace * this.state.speed * this.quality;
      this.budget += pace * Math.min(3, elapsed / FRAME_MS);
      const steps = Math.floor(this.budget);
      this.budget -= steps;
      for (let i = 0; i < steps; i++) this.engine.step();
    }
    this.renderer.render(this.engine, this.theme, null);
    if (this.state.engine === 'grayscott') this.phaseMap.advance(Math.ceil((this.software ? 4 : 20) * this.quality));
    this.measure(now);
  }

  private measure(now: number): void {
    const sample = this.renderer.pollSample();
    if (sample) {
      this.stats.entropy = entropy(sample);
      this.stats.activity = activity(this.sample, sample);
      this.sample = sample;
    }
    if (now >= this.nextSample) {
      this.nextSample = now + SAMPLE_MS;
      this.renderer.requestSample();
    }
  }

  /** Renders the plate again at print size: 4096 pixels, or less where the GPU has a lower limit. */
  capture(): ImageData {
    const { gl } = this;
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, this.software ? 4096 : this.compact ? 2048 : 4096);
    const image = this.renderer.capture(this.engine, this.theme, limit);
    // Rendering at print size is slow, but only once.
    this.lastFrame = 0;
    return image;
  }
}
