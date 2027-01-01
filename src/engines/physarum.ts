import {
  depositFor,
  GRID,
  MAX_FOOD,
  MAX_SMELL,
  MAX_TRAIL,
  PRESETS,
  PULSE_PERIOD,
  RETURN_RATE,
  seedAgents,
  STRIDE,
} from '../models/physarum';
import { createRng } from '../models/rng';
import type { Params } from '../models/types';
import { drawFullscreen, PingPong, Program, Target, type Gl } from '../render/gl';
import type { LabState } from '../state';
import { NO_NODES, type Engine, type FieldLook } from './engine';

/** Agents are stored in rows of this length. */
const ROW = 512;

const HASH = `
// PCG hash: one random number in [0, 1) per agent and step.
float random(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  return float(v.x >> 8u) / 16777216.0;
}`;

const MOVE = `
uniform sampler2D uAgents, uTrail, uFood;
uniform float uSensorAngle, uSensorDistance, uTurn;
uniform int uTick;
uniform vec2 uNodes[${MAX_FOOD}];
uniform int uNodeCount;
out vec4 outAgent;
${HASH}

float smell(vec2 p, float heading) {
  vec2 uv = (p + uSensorDistance * vec2(cos(heading), sin(heading))) / ${GRID}.0;
  // The sense saturates, so thick veins do not draw every agent away from thin ones.
  return min(texture(uTrail, uv).r, ${MAX_SMELL.toFixed(1)}) + texture(uFood, uv).r;
}

void main() {
  vec4 agent = texelFetch(uAgents, ivec2(gl_FragCoord.xy), 0);
  float heading = agent.z;
  float left = smell(agent.xy, heading + uSensorAngle);
  float front = smell(agent.xy, heading);
  float right = smell(agent.xy, heading - uSensorAngle);
  float coin = random(uvec3(uvec2(gl_FragCoord.xy), uint(uTick)));
  float turn = 0.0;
  if (front < left && front < right) turn = coin < 0.5 ? 1.0 : -1.0;
  else if (front < left || front < right) turn = left > right ? 1.0 : -1.0;
  heading = mod(heading + turn * uTurn, 6.283185307);
  vec2 p = agent.xy + ${STRIDE.toFixed(1)} * vec2(cos(heading), sin(heading));
  // A few agents start again from a random food source. They keep exploring routes between the sources.
  uvec3 key = uvec3(uvec2(gl_FragCoord.xy), uint(uTick));
  if (uNodeCount > 0 && random(key + 7919u) < ${RETURN_RATE}) {
    p = uNodes[int(random(key + 104729u) * float(uNodeCount))] * ${GRID}.0;
    heading = coin * 6.283185307;
  }
  outAgent = vec4(mod(p, ${GRID}.0), heading, 0.0);
}`;

/** Red is the trail. Green follows it slowly, which tells old veins from new ones. */
const DIFFUSE = `
uniform sampler2D uTrail, uFood;
uniform float uDecay;
in vec2 vUv;
out vec4 outTrail;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float sum = 0.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++)
      sum += texelFetch(uTrail, (p + ivec2(x, y)) & ${GRID - 1}, 0).r;
  float trail = clamp(sum / 9.0 * (1.0 - uDecay), 0.0, ${MAX_TRAIL.toFixed(1)});
  float old = texelFetch(uTrail, p, 0).g;
  outTrail = vec4(trail, mix(old, trail, 0.02), 0.0, 1.0);
}`;

const DEPOSIT_VERTEX = `
uniform sampler2D uAgents;
void main() {
  vec2 p = texelFetch(uAgents, ivec2(gl_VertexID % ${ROW}, gl_VertexID / ${ROW}), 0).xy;
  gl_Position = vec4((floor(p) + 0.5) / ${GRID / 2}.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

const DEPOSIT = `
uniform float uDeposit;
out vec4 outTrail;
void main() { outTrail = vec4(uDeposit, 0.0, 0.0, 0.0); }`;

/** Food smells strongly at its centre and faintly from far away. */
const FOOD = `
uniform vec2 uNodes[${MAX_FOOD}];
uniform int uNodeCount;
in vec2 vUv;
out vec4 outFood;
void main() {
  float smell = 0.0;
  for (int i = 0; i < uNodeCount; i++) {
    vec2 d = vUv - uNodes[i];
    d -= round(d);
    float r = length(d);
    smell += 2.5 * exp(-r * r / 0.0004) + 0.1 * exp(-r / 0.07);
  }
  outFood = vec4(smell, 0.0, 0.0, 1.0);
}`;

const VIEW = `
uniform sampler2D uTrail;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 t = texture(uTrail, vUv).rg;
  float trail = 1.0 - exp(-0.85 * t.r);
  outColor = vec4(trail * trail * 0.6 + trail * 0.38, 0.25 * (1.0 - exp(-0.8 * t.g)), 0.0, 1.0);
}`;

export class PhysarumEngine implements Engine {
  population = 0;
  steps = 0;
  look: FieldLook = { relief: 0.5, glow: 0.6, nodes: NO_NODES };
  private readonly move: Program;
  private readonly diffuse: Program;
  private readonly deposit: Program;
  private readonly foodProgram: Program;
  private readonly view: Program;
  private readonly trail: PingPong;
  private readonly food: Target;
  private agents: PingPong | null = null;
  private pulse = 0;
  private params: Params = {};

  constructor(private readonly gl: Gl) {
    this.move = new Program(gl, MOVE);
    this.diffuse = new Program(gl, DIFFUSE);
    this.deposit = new Program(gl, DEPOSIT, DEPOSIT_VERTEX);
    this.foodProgram = new Program(gl, FOOD);
    this.view = new Program(gl, VIEW);
    this.trail = new PingPong(gl, GRID, GRID, { format: 'RGBA16F', filter: 'linear' });
    this.food = new Target(gl, GRID, GRID, { format: 'RGBA16F', filter: 'linear' });
  }

  load(state: LabState, count: number): void {
    const preset = PRESETS.find((p) => p.id === state.preset)!;
    if (count !== this.population) {
      this.agents?.dispose();
      this.agents = new PingPong(this.gl, ROW, count / ROW, { format: 'RGBA32F' });
      this.population = count;
    }
    this.pulse = preset.pulse;
    this.agents!.read.upload(seedAgents(count, { spawn: preset.spawn, food: state.food }, createRng(state.seed)));
    this.clear();
    this.steps = 0;
    this.update(state);
  }

  update(state: LabState): void {
    const { gl } = this;
    this.params = state.params;
    const nodes = new Float32Array(state.food.flat());
    this.look = { ...this.look, nodes };
    this.food.bind();
    this.foodProgram.use().vec2s('uNodes', nodes).int('uNodeCount', nodes.length / 2);
    drawFullscreen(gl);
  }

  step(): void {
    const { gl, trail, params } = this;
    const agents = this.agents!;
    const beat = 1 + this.pulse * Math.sin((this.steps / PULSE_PERIOD) * 2 * Math.PI);

    agents.write.bind();
    this.move
      .use()
      .texture('uAgents', 0, agents.read.texture)
      .texture('uTrail', 1, trail.read.texture)
      .texture('uFood', 2, this.food.texture)
      .float('uSensorAngle', (params.sensorAngle! * Math.PI) / 180)
      .float('uSensorDistance', params.sensorDistance! * beat)
      .float('uTurn', (params.turn! * Math.PI) / 180)
      .int('uTick', this.steps)
      .vec2s('uNodes', this.look.nodes)
      .int('uNodeCount', this.look.nodes.length / 2);
    drawFullscreen(gl);
    agents.swap();

    trail.write.bind();
    this.diffuse.use().texture('uTrail', 0, trail.read.texture).float('uDecay', params.decay!);
    drawFullscreen(gl);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.deposit
      .use()
      .texture('uAgents', 0, agents.read.texture)
      .float('uDeposit', depositFor(this.population, GRID * GRID, params.decay!));
    gl.drawArrays(gl.POINTS, 0, this.population);
    gl.disable(gl.BLEND);
    trail.swap();
    this.steps++;
  }

  /** Wipes the trail. The food belongs to the lab state. */
  clear(): void {
    this.trail.read.bind();
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  /** Food is part of the lab state, so the app handles clicks. */
  stroke(): void {}

  paint(target: Target): void {
    target.bind();
    this.view.use().texture('uTrail', 0, this.trail.read.texture);
    drawFullscreen(this.gl);
  }

  /** The trail as (trail, slow trail, 0, 1) per cell. */
  read(): Float32Array {
    return this.trail.read.read();
  }

  readAgents(): Float32Array {
    return this.agents!.read.read();
  }
}
