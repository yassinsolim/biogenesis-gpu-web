import type { Engine } from '../engines/engine';
import { MAX_FOOD } from '../models/physarum';
import { AsyncReader, drawFullscreen, Program, Target, type Gl } from './gl';
import { colormap, hexToRgb, type Theme } from './themes';

/** Side of the texture in which fields are prepared for display. */
const FIELD_VIEW = 512;
/** The statistics use a mip level of about this size. */
const SAMPLE_SIZE = 64;

const COMMON = `
uniform sampler2D uView;

// Cubic B-spline from four bilinear samples. Hides the pixel grid in large prints and in the glow.
vec4 smoothView(vec2 uv, float level) {
  float size = float(textureSize(uView, int(level)).x);
  vec2 x = uv * size - 0.5;
  vec2 f = fract(x);
  x -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g1 = 1.0 - w0 - w1, g0 = w0 + w1;
  vec2 a = (x + w1 / g0 - 0.5) / size, b = (x + w3 / g1 + 1.5) / size;
  return g0.y * (g0.x * textureLod(uView, a, level) + g1.x * textureLod(uView, vec2(b.x, a.y), level))
       + g1.y * (g0.x * textureLod(uView, vec2(a.x, b.y), level) + g1.x * textureLod(uView, b, level));
}

float dither() { return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; }
float vignette(vec2 uv) { vec2 d = uv - 0.5; return 1.0 - 0.55 * dot(d, d); }`;

/** Lights a scalar field like a thin relief and maps it to colours. */
const FIELD = `
uniform sampler2D uColormap;
uniform float uRelief, uGlow;
uniform vec2 uNodes[${MAX_FOOD}];
uniform int uNodeCount;
uniform vec3 uAccent;
in vec2 vUv;
out vec4 outColor;
${COMMON}

vec3 palette(float v) { return texture(uColormap, vec2(0.002 + 0.996 * clamp(v, 0.0, 1.0), 0.5)).rgb; }

void main() {
  float e = 1.0 / float(textureSize(uView, 0).x);
  vec2 c = smoothView(vUv, 0.0).rg;
  vec2 slope = vec2(smoothView(vUv + vec2(e, 0.0), 0.0).r, smoothView(vUv + vec2(0.0, e), 0.0).r) - c.r;
  vec3 normal = normalize(vec3(-slope * uRelief * 9.0, 1.0));
  const vec3 LIGHT = normalize(vec3(-0.5, 0.65, 0.75));
  float flatLight = LIGHT.z;
  float light = 1.0 + 0.6 * (dot(normal, LIGHT) - flatLight);
  float shine = pow(max(0.0, reflect(-LIGHT, normal).z), 24.0) - pow(flatLight, 24.0);

  float glow = 0.5 * smoothView(vUv, 3.0).r + 0.5 * smoothView(vUv, 5.0).r;
  vec3 color = palette(max(c.r, c.g)) * light;
  color += palette(0.72) * max(0.0, shine) * 0.35 * smoothstep(0.1, 0.5, c.r);
  color += palette(0.25 + 0.5 * glow) * glow * uGlow * (1.0 - 0.7 * c.r);

  for (int i = 0; i < uNodeCount; i++) {
    vec2 d = vUv - uNodes[i];
    float r = length(d - round(d));
    float aa = fwidth(r) + 1e-5;
    color = mix(color, uAccent, smoothstep(aa, -aa, abs(r - 0.0105) - 0.0011));
    color = mix(color, mix(uAccent, vec3(1.0), 0.6), smoothstep(aa, -aa, r - 0.0045));
    color += uAccent * 0.35 * exp(-r * r / 0.0003);
  }
  outColor = vec4(color * vignette(vUv) + dither(), 1.0);
}`;

const POINTS = `
uniform sampler2D uColormap;
in vec2 vUv;
out vec4 outColor;
${COMMON}
void main() {
  float top = floor(log2(float(textureSize(uView, 0).x)));
  vec3 light = texture(uView, vUv).rgb;
  light += 0.5 * smoothView(vUv, top - 7.0).rgb;
  light += 0.4 * smoothView(vUv, top - 5.0).rgb;
  // Compresses brightness, not each channel, so dense clusters keep their hue.
  float peak = max(max(light.r, light.g), light.b) + 1e-4;
  light *= (1.0 - exp(-1.3 * peak)) / peak;
  vec3 backdrop = texture(uColormap, vec2(0.01, 0.5)).rgb;
  outColor = vec4(backdrop + pow(light, vec3(1.0 / 2.2)) * vignette(vUv) * (1.0 - backdrop) + dither(), 1.0);
}`;

export class Renderer {
  private readonly field: Program;
  private readonly points: Program;
  private readonly fieldView: Target;
  private readonly palette: Target;
  private readonly reader: AsyncReader;
  private pointView: Target | null = null;
  private paletteTheme: Theme | null = null;
  private lastView: Target | null = null;

  constructor(private readonly gl: Gl) {
    this.field = new Program(gl, FIELD);
    this.points = new Program(gl, POINTS);
    this.fieldView = new Target(gl, FIELD_VIEW, FIELD_VIEW, { format: 'RGBA16F', filter: 'mipmap' });
    this.palette = new Target(gl, 256, 1, { format: 'RGBA8', filter: 'linear', wrap: 'clamp' });
    this.reader = new AsyncReader(gl);
  }

  /** Draws the engine into a target, or onto the canvas when `output` is null. */
  render(engine: Engine, theme: Theme, output: Target | null): void {
    const { gl } = this;
    if (theme !== this.paletteTheme) {
      this.palette.upload(colormap(theme.stops));
      this.paletteTheme = theme;
    }
    const width = output?.width ?? gl.drawingBufferWidth;
    const height = output?.height ?? gl.drawingBufferHeight;

    const view = engine.look ? this.fieldView : this.pointsTarget(width, height);
    engine.paint(view, theme);
    view.buildMipmaps();
    this.lastView = view;

    if (output) output.bind();
    else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
    }
    const program = (engine.look ? this.field : this.points).use();
    program.texture('uView', 0, view.texture).texture('uColormap', 1, this.palette.texture);
    if (engine.look) {
      const { relief, glow, nodes } = engine.look;
      const [r, g, b] = hexToRgb(theme.accent);
      program
        .float('uRelief', relief)
        .float('uGlow', glow)
        .vec2s('uNodes', nodes)
        .int('uNodeCount', nodes.length / 2)
        .vec3('uAccent', r / 255, g / 255, b / 255);
    }
    drawFullscreen(gl);
  }

  private pointsTarget(width: number, height: number): Target {
    if (this.pointView?.width !== width || this.pointView.height !== height) {
      this.pointView?.dispose();
      this.pointView = new Target(this.gl, width, height, { format: 'RGBA16F', filter: 'mipmap', wrap: 'clamp' });
    }
    return this.pointView;
  }

  /** Asks for a small copy of the last picture's brightness, unless one is already on its way. */
  requestSample(): void {
    const view = this.lastView;
    if (!view || this.reader.busy) return;
    const level = Math.max(0, Math.round(Math.log2(view.width / SAMPLE_SIZE)));
    this.reader.request(view.texture, level, Math.max(1, view.width >> level), Math.max(1, view.height >> level));
  }

  /** Brightness from 0 to 1, once the copy has arrived. */
  pollSample(): Float32Array | null {
    const rgba = this.reader.poll();
    if (!rgba) return null;
    const out = new Float32Array(rgba.length / 4);
    for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!));
    return out;
  }

  /** Renders a square picture of the given size and returns its rows from top to bottom. */
  capture(engine: Engine, theme: Theme, size: number): ImageData {
    const { gl } = this;
    const target = new Target(gl, size, size, { format: 'RGBA8' });
    try {
      this.render(engine, theme, target);
      const pixels = new Uint8Array(size * size * 4);
      target.bind();
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const image = new ImageData(size, size);
      const row = size * 4;
      for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
      return image;
    } finally {
      target.dispose();
    }
  }
}
