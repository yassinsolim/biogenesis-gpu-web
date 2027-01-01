import { GRID, kernelTaps, organismPatch, PRESETS, ringKernel, seedLenia, type LeniaPreset } from '../models/lenia';
import { createRng, type Rng } from '../models/rng';
import type { Params } from '../models/types';
import { drawFullscreen, PingPong, Program, Target, type Gl } from '../render/gl';
import type { LabState } from '../state';
import { NO_NODES, type Engine, type FieldLook, type Stroke } from './engine';

/** Red holds the density, green the neighbourhood potential of the last step (for display only). */
const STEP = `
uniform sampler2D uField, uTaps;
uniform int uTapCount;
uniform float uCentre, uMu, uSigma, uDt;
out vec2 outField;

float at(ivec2 p) { return texelFetch(uField, p & ${GRID - 1}, 0).r; }

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float own = at(p);
  float u = uCentre * own;
  for (int i = 0; i < uTapCount; i++) {
    vec3 tap = texelFetch(uTaps, ivec2(i, 0), 0).xyz;
    ivec2 d = ivec2(tap.xy);
    ivec2 q = ivec2(-d.y, d.x);
    u += tap.z * (at(p + d) + at(p + q) + at(p - d) + at(p - q));
  }
  float e = (u - uMu) / uSigma;
  float growth = 2.0 * exp(-0.5 * e * e) - 1.0;
  outField = vec2(clamp(own + uDt * growth, 0.0, 1.0), u);
}`;

const STAMP = `
uniform sampler2D uField, uPatch;
uniform ivec2 uCorner;
out vec2 outField;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 c = texelFetch(uField, p, 0).rg;
  ivec2 q = (p - uCorner) & ${GRID - 1};
  if (all(lessThan(q, textureSize(uPatch, 0)))) c.r = max(c.r, texelFetch(uPatch, q, 0).r);
  outField = c;
}`;

const ERASE = `
uniform sampler2D uField;
uniform vec2 uPoint;
uniform float uRadius;
out vec2 outField;
void main() {
  vec2 d = gl_FragCoord.xy - uPoint;
  d -= ${GRID}.0 * round(d / ${GRID}.0);
  outField = length(d) < uRadius ? vec2(0.0) : texelFetch(uField, ivec2(gl_FragCoord.xy), 0).rg;
}`;

const VIEW = `
uniform sampler2D uField;
uniform float uMu;
in vec2 vUv;
out vec4 outColor;
void main() {
  // Manual bilinear filter: 32-bit textures need an extension for it.
  vec2 x = vUv * ${GRID}.0 - 0.5;
  ivec2 i = ivec2(floor(x));
  vec2 t = fract(x);
  #define F(a, b) texelFetch(uField, (i + ivec2(a, b)) & ${GRID - 1}, 0).rg
  vec2 c = mix(mix(F(0, 0), F(1, 0), t.x), mix(F(0, 1), F(1, 1), t.x), t.y);
  outColor = vec4(0.95 * pow(c.r, 0.7), 0.42 * smoothstep(0.0, 1.6 * uMu, c.g), 0.0, 1.0);
}`;

export class LeniaEngine implements Engine {
  readonly population = GRID * GRID;
  readonly look: FieldLook = { relief: 0.8, glow: 0.55, nodes: NO_NODES };
  steps = 0;
  private readonly stepProgram: Program;
  private readonly stampProgram: Program;
  private readonly eraseProgram: Program;
  private readonly viewProgram: Program;
  private readonly field: PingPong;
  private taps: Target | null = null;
  private tapCount = 0;
  private centre = 0;
  private preset: LeniaPreset = PRESETS[0]!;
  private params: Params = {};
  private rng: Rng = createRng(1);

  constructor(private readonly gl: Gl) {
    this.stepProgram = new Program(gl, STEP);
    this.stampProgram = new Program(gl, STAMP);
    this.eraseProgram = new Program(gl, ERASE);
    this.viewProgram = new Program(gl, VIEW);
    this.field = new PingPong(gl, GRID, GRID, { format: 'RG32F' });
  }

  load(state: LabState): void {
    this.preset = PRESETS.find((p) => p.id === state.preset)!;
    this.rng = createRng(state.seed);

    const { taps, centre } = kernelTaps(ringKernel(this.preset.radius, this.preset.rings));
    this.tapCount = taps.length / 4;
    this.centre = centre;
    this.taps?.dispose();
    this.taps = new Target(this.gl, this.tapCount, 1, { format: 'RGBA32F' });
    this.taps.upload(taps);

    this.fill(seedLenia(GRID, this.preset, this.rng));
    this.steps = 0;
    this.update(state);
  }

  private fill(density: Float32Array): void {
    const field = new Float32Array(GRID * GRID * 2);
    for (let i = 0; i < density.length; i++) field[i * 2] = density[i]!;
    this.field.read.upload(field);
  }

  update(state: LabState): void {
    this.params = state.params;
  }

  step(): void {
    const { gl, field, params } = this;
    field.write.bind();
    this.stepProgram
      .use()
      .texture('uField', 0, field.read.texture)
      .texture('uTaps', 1, this.taps!.texture)
      .int('uTapCount', this.tapCount)
      .float('uCentre', this.centre)
      .float('uMu', params.mu!)
      .float('uSigma', params.sigma!)
      .float('uDt', params.dt!);
    drawFullscreen(gl);
    field.swap();
    this.steps++;
  }

  clear(): void {
    this.fill(new Float32Array(GRID * GRID));
  }

  stroke({ to, tool, phase }: Stroke): void {
    const { gl, field } = this;
    if (phase === 'up' || (tool === 0 && phase !== 'down')) return;
    if (tool === 0) {
      const patch = organismPatch(this.preset, this.rng);
      const texture = new Target(gl, patch.size, patch.size, { format: 'R32F' });
      texture.upload(patch.cells);
      field.write.bind();
      this.stampProgram.use().texture('uField', 0, field.read.texture).texture('uPatch', 1, texture.texture);
      this.stampProgram.ivec2('uCorner', Math.round(to[0] * GRID) - patch.size / 2, Math.round(to[1] * GRID) - patch.size / 2);
      drawFullscreen(gl);
      texture.dispose();
    } else {
      field.write.bind();
      this.eraseProgram.use().texture('uField', 0, field.read.texture);
      this.eraseProgram.vec2('uPoint', to[0] * GRID, to[1] * GRID).float('uRadius', this.params.brush!);
      drawFullscreen(gl);
    }
    field.swap();
  }

  paint(target: Target): void {
    target.bind();
    this.viewProgram.use().texture('uField', 0, this.field.read.texture).float('uMu', this.params.mu!);
    drawFullscreen(this.gl);
  }

  read(): Float32Array {
    return this.field.read.read();
  }
}
