import { CURSOR_RADIUS, DT, PRESETS, radiusScale, seedParticles, SPECIES } from '../models/particleLife';
import { createRng } from '../models/rng';
import type { Params, Point } from '../models/types';
import { drawFullscreen, PingPong, Program, Target, type Gl } from '../render/gl';
import { hexToRgb, type Theme } from '../render/themes';
import type { LabState } from '../state';
import type { Engine, Stroke } from './engine';

const ROW = 64;
/** Extra acceleration under the cursor. */
const CURSOR_PULL = 9;

const STEP = `
uniform sampler2D uState;
// A texture and not an array: Direct3D returned wrong values for arrays indexed inside the loop.
uniform sampler2D uMatrix;
uniform int uCount;
uniform float uRadius, uCore, uStrength, uDamping;
uniform vec3 uCursor;  // position and signed pull
out vec4 outState;

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  int self = cell.y * ${ROW} + cell.x;
  int species = self % ${SPECIES};

  vec4 me = texelFetch(uState, cell, 0);
  vec2 acceleration = vec2(0.0);
  float limit = uRadius * uRadius;
  for (int j = 0; j < uCount; j++) {
    vec2 d = texelFetch(uState, ivec2(j % ${ROW}, j / ${ROW}), 0).xy - me.xy;
    d -= round(d);
    float rr = dot(d, d);
    if (rr == 0.0 || rr >= limit) continue;
    float gap = sqrt(rr);
    float r = gap / uRadius;
    float force = r < uCore
      ? r / uCore - 1.0
      : texelFetch(uMatrix, ivec2(j % ${SPECIES}, species), 0).r * (1.0 - abs(2.0 * r - 1.0 - uCore) / (1.0 - uCore));
    acceleration += d / gap * force;
  }
  acceleration *= uStrength * uRadius;

  vec2 c = uCursor.xy - me.xy;
  c -= round(c);
  float reach = length(c);
  if (reach > 1e-5) acceleration += uCursor.z * c / reach * max(0.0, 1.0 - reach / ${CURSOR_RADIUS});

  vec2 velocity = me.zw * (1.0 - uDamping) + acceleration * ${DT};
  outState = vec4(fract(me.xy + velocity * ${DT}), velocity);
}`;

const POINT_VERTEX = `
uniform sampler2D uState;
uniform vec3 uColors[${SPECIES}];
uniform float uPointSize;
flat out vec3 vColor;
void main() {
  vec4 p = texelFetch(uState, ivec2(gl_VertexID % ${ROW}, gl_VertexID / ${ROW}), 0);
  gl_Position = vec4(p.xy * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = uPointSize;
  vColor = uColors[gl_VertexID % ${SPECIES}];
}`;

/** A bright core inside a soft halo. */
const POINT = `
flat in vec3 vColor;
out vec4 outColor;
void main() {
  float r = 2.0 * length(gl_PointCoord - 0.5);
  float halo = max(0.0, 1.0 - r);
  float core = smoothstep(0.42, 0.24, r);
  outColor = vec4(vColor * (core + 0.1 * halo * halo) + 0.08 * core, 1.0);
}`;

export class ParticleLifeEngine implements Engine {
  readonly look = null;
  population = 0;
  steps = 0;
  private readonly stepProgram: Program;
  private readonly pointProgram: Program;
  private particles: PingPong | null = null;
  private readonly matrix: Target;
  private params: Params = {};
  private cursor: { at: Point; pull: number } | null = null;

  constructor(private readonly gl: Gl) {
    this.stepProgram = new Program(gl, STEP);
    this.matrix = new Target(gl, SPECIES, SPECIES, { format: 'R32F' });
    this.pointProgram = new Program(gl, POINT, POINT_VERTEX);
  }

  load(state: LabState, count: number): void {
    const preset = PRESETS.find((p) => p.id === state.preset)!;
    if (count !== this.population) {
      this.particles?.dispose();
      this.particles = new PingPong(this.gl, ROW, count / ROW, { format: 'RGBA32F' });
      this.population = count;
    }
    this.particles!.read.upload(seedParticles(count, preset.spawn, createRng(state.seed)));
    this.steps = 0;
    this.update(state);
  }

  update(state: LabState): void {
    this.params = state.params;
    this.matrix.upload(new Float32Array(state.matrix));
  }

  step(): void {
    const { gl, params, cursor } = this;
    const particles = this.particles!;
    particles.write.bind();
    this.stepProgram
      .use()
      .texture('uState', 0, particles.read.texture)
      .int('uCount', this.population)
      .texture('uMatrix', 1, this.matrix.texture)
      .float('uRadius', params.radius! * radiusScale(this.population))
      .float('uCore', params.core!)
      .float('uStrength', params.strength!)
      .float('uDamping', params.damping!)
      .vec3('uCursor', cursor?.at[0] ?? 0, cursor?.at[1] ?? 0, cursor?.pull ?? 0);
    drawFullscreen(gl);
    particles.swap();
    this.steps++;
  }

  /** The particles stay. Clearing the forces is a change to the lab state. */
  clear(): void {}

  stroke({ to, tool, phase }: Stroke): void {
    this.cursor = phase === 'up' ? null : { at: to, pull: tool === 0 ? CURSOR_PULL : -CURSOR_PULL };
  }

  paint(target: Target, theme: Theme): void {
    const { gl } = this;
    target.bind();
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const colors = theme.species.flatMap((hex) => hexToRgb(hex).map((c) => (c / 255) ** 2.2));
    this.pointProgram
      .use()
      .texture('uState', 0, this.particles!.read.texture)
      .vec3s('uColors', colors)
      .float('uPointSize', Math.max(5, target.height * 0.0175 * radiusScale(this.population)));
    gl.drawArrays(gl.POINTS, 0, this.population);
    gl.disable(gl.BLEND);
  }

  read(): Float32Array {
    return this.particles!.read.read();
  }
}
