const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const FULLSCREEN = `
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

export type Gl = WebGL2RenderingContext;

export class Program {
  private readonly handle: WebGLProgram;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  constructor(
    private readonly gl: Gl,
    fragment: string,
    vertex: string = FULLSCREEN,
  ) {
    this.handle = gl.createProgram()!;
    const shaders = [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const;
    const compiled = shaders.map(([type, source]) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, HEADER + source);
      gl.compileShader(shader);
      gl.attachShader(this.handle, shader);
      return shader;
    });
    gl.linkProgram(this.handle);
    if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      const logs = [gl.getProgramInfoLog(this.handle), ...compiled.map((s) => gl.getShaderInfoLog(s))];
      throw new Error(`Shader failed to build: ${logs.filter(Boolean).join('\n')}`);
    }
    for (const shader of compiled) gl.deleteShader(shader);
  }

  use(): this {
    this.gl.useProgram(this.handle);
    return this;
  }

  private at(name: string): WebGLUniformLocation | null {
    let location = this.locations.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(this.handle, name);
      this.locations.set(name, location);
    }
    return location;
  }

  int(name: string, v: number): this {
    this.gl.uniform1i(this.at(name), v);
    return this;
  }

  float(name: string, v: number): this {
    this.gl.uniform1f(this.at(name), v);
    return this;
  }

  vec2(name: string, x: number, y: number): this {
    this.gl.uniform2f(this.at(name), x, y);
    return this;
  }

  vec3(name: string, x: number, y: number, z: number): this {
    this.gl.uniform3f(this.at(name), x, y, z);
    return this;
  }

  vec4(name: string, x: number, y: number, z: number, w: number): this {
    this.gl.uniform4f(this.at(name), x, y, z, w);
    return this;
  }

  ivec2(name: string, x: number, y: number): this {
    this.gl.uniform2i(this.at(name), x, y);
    return this;
  }

  vec2s(name: string, v: Float32List): this {
    if (v.length > 0) this.gl.uniform2fv(this.at(name), v);
    return this;
  }

  vec3s(name: string, v: Float32List): this {
    this.gl.uniform3fv(this.at(name), v);
    return this;
  }

  texture(name: string, unit: number, texture: WebGLTexture): this {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    return this.int(name, unit);
  }
}

const FORMATS = {
  R32F: ['R32F', 'RED', 'FLOAT', 1],
  RG32F: ['RG32F', 'RG', 'FLOAT', 2],
  RGBA32F: ['RGBA32F', 'RGBA', 'FLOAT', 4],
  RGBA16F: ['RGBA16F', 'RGBA', 'HALF_FLOAT', 4],
  RGBA8: ['RGBA8', 'RGBA', 'UNSIGNED_BYTE', 4],
} as const;

export type Format = keyof typeof FORMATS;

export interface TargetOptions {
  format: Format;
  /** `mipmap` allocates every level and filters between them. 32-bit formats only support `nearest`. */
  filter?: 'nearest' | 'linear' | 'mipmap';
  wrap?: 'repeat' | 'clamp';
}

/** A texture that can be drawn into. */
export class Target {
  readonly texture: WebGLTexture;
  private readonly framebuffer: WebGLFramebuffer;

  constructor(
    private readonly gl: Gl,
    readonly width: number,
    readonly height: number,
    private readonly options: TargetOptions,
  ) {
    const [internal] = FORMATS[options.format];
    const filter = options.filter ?? 'nearest';
    this.texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const levels = filter === 'mipmap' ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl[internal], width, height);
    const wrap = options.wrap === 'clamp' ? gl.CLAMP_TO_EDGE : gl.REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === 'nearest' ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      filter === 'mipmap' ? gl.LINEAR_MIPMAP_LINEAR : filter === 'linear' ? gl.LINEAR : gl.NEAREST,
    );
    this.framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
      throw new Error(`This browser cannot draw into ${options.format} textures.`);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  bind(): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.framebuffer);
    this.gl.viewport(0, 0, this.width, this.height);
  }

  upload(data: Float32Array | Uint8Array): void {
    const { gl } = this;
    const [, format, type] = FORMATS[this.options.format];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.width, this.height, gl[format], gl[type], data);
  }

  buildMipmaps(): void {
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
    this.gl.generateMipmap(this.gl.TEXTURE_2D);
  }

  /** Copies the contents to the CPU and waits for the GPU. Not for use in every frame. */
  read(): Float32Array {
    const [, , , channels] = FORMATS[this.options.format];
    const rgba = new Float32Array(this.width * this.height * 4);
    this.bind();
    this.gl.readPixels(0, 0, this.width, this.height, this.gl.RGBA, this.gl.FLOAT, rgba);
    if (channels === 4) return rgba;
    return rgba.filter((_, i) => i % 4 < channels);
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }
}

/** Two targets of the same kind: a pass reads one and writes the other. */
export class PingPong {
  read: Target;
  write: Target;

  constructor(gl: Gl, width: number, height: number, options: TargetOptions) {
    this.read = new Target(gl, width, height, options);
    this.write = new Target(gl, width, height, options);
  }

  swap(): void {
    [this.read, this.write] = [this.write, this.read];
  }

  dispose(): void {
    this.read.dispose();
    this.write.dispose();
  }
}

/** Covers the bound target with one triangle. */
export function drawFullscreen(gl: Gl): void {
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Reads a small mip level without stalling: the copy is collected in a later frame. */
export class AsyncReader {
  private readonly framebuffer: WebGLFramebuffer;
  private readonly buffer: WebGLBuffer;
  private pending: { fence: WebGLSync; length: number } | null = null;

  constructor(private readonly gl: Gl) {
    this.framebuffer = gl.createFramebuffer()!;
    this.buffer = gl.createBuffer()!;
  }

  get busy(): boolean {
    return this.pending !== null;
  }

  request(texture: WebGLTexture, level: number, width: number, height: number): void {
    const { gl } = this;
    const length = width * height * 4;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, level);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, length * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    this.pending = { fence: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, length };
    gl.flush();
  }

  /** The RGBA values once they have arrived. */
  poll(): Float32Array | null {
    const { gl, pending } = this;
    if (!pending) return null;
    const status = gl.clientWaitSync(pending.fence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return null;
    gl.deleteSync(pending.fence);
    this.pending = null;
    if (status === gl.WAIT_FAILED) return null;
    const out = new Float32Array(pending.length);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return out;
  }
}
