import { CORNER, DROP, DU, DV, EDGE, GRID, PHASE, PRESETS, seedGrayScott } from '../models/grayScott';
import { createRng } from '../models/rng';
import type { Params } from '../models/types';
import { drawFullscreen, PingPong, Program, Target, type Gl } from '../render/gl';
import type { LabState } from '../state';
import { NO_NODES, type Engine, type FieldLook, type Stroke } from './engine';

const f = (v: number) => v.toFixed(6);

const STEP = `
uniform sampler2D uField;
uniform vec4 uRates;  // feed and kill at the lower left corner, then their change across the plate
uniform bool uWrap;
out vec2 outField;

vec2 at(ivec2 p) {
  ivec2 size = textureSize(uField, 0);
  p = uWrap ? (p + size) % size : clamp(p, ivec2(0), size - 1);
  return texelFetch(uField, p, 0).rg;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 rates = uRates.xy + uRates.zw * (gl_FragCoord.yx / vec2(textureSize(uField, 0).yx));
  vec2 c = at(p);
  vec2 laplacian = -c
    + ${f(EDGE)} * (at(p + ivec2(1, 0)) + at(p - ivec2(1, 0)) + at(p + ivec2(0, 1)) + at(p - ivec2(0, 1)))
    + ${f(CORNER)} * (at(p + ivec2(1, 1)) + at(p - ivec2(1, 1)) + at(p + ivec2(1, -1)) + at(p + ivec2(-1, 1)));
  float reaction = c.x * c.y * c.y;
  outField = clamp(c + vec2(${f(DU)}, ${f(DV)}) * laplacian + vec2(
    rates.x * (1.0 - c.x) - reaction,
    reaction - (rates.x + rates.y) * c.y), 0.0, 1.0);
}`;

/** Fills a capsule from uFrom to uTo, across the wrapping edges. */
const BRUSH = `
uniform sampler2D uField;
uniform vec2 uFrom, uTo;
uniform float uRadius;
uniform bool uWash;
out vec2 outField;
void main() {
  vec2 c = texelFetch(uField, ivec2(gl_FragCoord.xy), 0).rg;
  float size = float(textureSize(uField, 0).x);
  vec2 line = uTo - uFrom;
  vec2 offset = gl_FragCoord.xy - uFrom;
  offset -= size * round((offset - 0.5 * line) / size);
  float t = clamp(dot(offset, line) / max(dot(line, line), 1e-6), 0.0, 1.0);
  bool inside = distance(offset, line * t) < uRadius;
  outField = inside ? (uWash ? vec2(1.0, 0.0) : vec2(${f(DROP.u)}, ${f(DROP.v)})) : c;
}`;

const VIEW = `
uniform sampler2D uField;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 c = texelFetch(uField, ivec2(vUv * vec2(textureSize(uField, 0))), 0).rg;
  float v = smoothstep(0.0, 0.42, c.y);
  outColor = vec4(v, 0.35 * (1.0 - c.x), 0.0, 1.0);
}`;

export class GrayScottEngine implements Engine {
  readonly population = GRID * GRID;
  readonly look: FieldLook = { relief: 1, glow: 0.35, nodes: NO_NODES };
  steps = 0;
  private readonly stepProgram: Program;
  private readonly brushProgram: Program;
  private readonly viewProgram: Program;
  private readonly field: PingPong;
  private params: Params = {};

  constructor(private readonly gl: Gl) {
    this.stepProgram = new Program(gl, STEP);
    this.brushProgram = new Program(gl, BRUSH);
    this.viewProgram = new Program(gl, VIEW);
    this.field = new PingPong(gl, GRID, GRID, { format: 'RG32F' });
  }

  load(state: LabState): void {
    const preset = PRESETS.find((p) => p.id === state.preset)!;
    this.field.read.upload(seedGrayScott(GRID, preset.drops, createRng(state.seed)));
    this.steps = 0;
    this.update(state);
  }

  update(state: LabState): void {
    this.params = state.params;
  }

  step(): void {
    const { gl, field, params } = this;
    field.write.bind();
    this.stepProgram.use().texture('uField', 0, field.read.texture).int('uWrap', 1);
    this.stepProgram.vec4('uRates', params.feed!, params.kill!, 0, 0);
    drawFullscreen(gl);
    field.swap();
    this.steps++;
  }

  clear(): void {
    this.field.read.upload(seedGrayScott(GRID, 0, createRng(0)));
  }

  stroke({ from, to, tool, phase }: Stroke): void {
    if (phase === 'up') return;
    const { gl, field } = this;
    field.write.bind();
    this.brushProgram.use().texture('uField', 0, field.read.texture);
    this.brushProgram
      .vec2('uFrom', from[0] * GRID, from[1] * GRID)
      .vec2('uTo', to[0] * GRID, to[1] * GRID)
      .float('uRadius', this.params.brush!)
      .int('uWash', tool);
    drawFullscreen(gl);
    field.swap();
  }

  paint(target: Target): void {
    target.bind();
    this.viewProgram.use().texture('uField', 0, this.field.read.texture);
    drawFullscreen(this.gl);
  }

  read(): Float32Array {
    return this.field.read.read();
  }
}

const MAP_SIZE = 320;
const MAP_STEPS = 9000;

/**
 * The same equations on a plate whose feed and kill rates vary from place to place. What grows at a point
 * shows what those rates produce, so the map draws itself while the exhibit runs.
 */
export class PhaseMap {
  readonly size = MAP_SIZE;
  private readonly step: Program;
  private readonly view: Program;
  private readonly field: PingPong;
  private readonly picture: Target;
  private steps = 0;

  constructor(private readonly gl: Gl) {
    this.step = new Program(gl, STEP);
    this.view = new Program(gl, VIEW);
    this.field = new PingPong(gl, MAP_SIZE, MAP_SIZE, { format: 'RG32F' });
    this.picture = new Target(gl, MAP_SIZE, MAP_SIZE, { format: 'RGBA8' });
    this.field.read.upload(seedGrayScott(MAP_SIZE, 260, createRng(7)));
  }

  get finished(): boolean {
    return this.steps >= MAP_STEPS;
  }

  advance(count: number): void {
    const { gl, field } = this;
    this.step.use().int('uWrap', 0);
    this.step.vec4('uRates', PHASE.fMin, PHASE.kMin, PHASE.fMax - PHASE.fMin, PHASE.kMax - PHASE.kMin);
    for (let i = 0; i < count && !this.finished; i++) {
      field.write.bind();
      this.step.texture('uField', 0, field.read.texture);
      drawFullscreen(gl);
      field.swap();
      this.steps++;
    }
  }

  /** Concentration of V as bytes, bottom row first, four per cell. The value is in the first one. */
  draw(out: Uint8Array): void {
    this.picture.bind();
    this.view.use().texture('uField', 0, this.field.read.texture);
    drawFullscreen(this.gl);
    this.gl.readPixels(0, 0, MAP_SIZE, MAP_SIZE, this.gl.RGBA, this.gl.UNSIGNED_BYTE, out);
  }
}
