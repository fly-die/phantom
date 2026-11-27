import { frequencyAt, type AxisScale, type FrequencyRange } from '../dsp/scale';

export type Colormap = 'ink' | 'slate';
export type Rgb = [number, number, number];

export interface WaterfallLook {
  floor: number;
  ceiling: number;
  scale: AxisScale;
  colormap: Colormap;
  paper: Rgb;
  ink: Rgb;
  slate: Rgb;
}

/** WebGL2 only promises textures 2048 texels tall, so bigger frames are pooled down to this. */
export const MAX_BINS = 2048;
const EMPTY_DB = -240;
const LOG_MIN_HZ = 50;

/** Shrinks a frame to at most MAX_BINS bins, keeping the loudest bin of each group. */
export function poolBins(frame: Float32Array): Float32Array {
  if (frame.length <= MAX_BINS) return frame;
  const factor = Math.ceil(frame.length / MAX_BINS);
  const pooled = new Float32Array(Math.ceil(frame.length / factor));
  for (let bin = 0; bin < pooled.length; bin++) {
    let loudest = -Infinity;
    for (let offset = 0; offset < factor; offset++) {
      const value = frame[bin * factor + offset];
      if (value !== undefined && value > loudest) loudest = value;
    }
    pooled[bin] = loudest;
  }
  return pooled;
}

/** Shared by the shader and the CPU side: maps a dB value to 0..1 and then to a colour. */
export function shade(db: number, look: WaterfallLook): Rgb {
  const v = Math.min(1, Math.max(0, (db - look.floor) / (look.ceiling - look.floor)));
  const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  if (look.colormap === 'slate') return v < 0.5 ? mix(look.paper, look.slate, v * 2) : mix(look.slate, look.ink, v * 2 - 1);
  return mix(look.paper, look.ink, v);
}

const VERTEX = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D u_frames;
uniform float u_head;
uniform float u_columns;
uniform float u_bins;
uniform float u_binHz;
uniform float u_min;
uniform float u_max;
uniform float u_log;
uniform float u_floor;
uniform float u_ceiling;
uniform float u_slate;
uniform vec3 u_paper;
uniform vec3 u_ink;
uniform vec3 u_mid;
in vec2 v_uv;
out vec4 color;
void main() {
  float column = mod(u_head + floor(v_uv.x * u_columns), u_columns);
  float hz = u_log > 0.5 ? u_min * pow(u_max / u_min, v_uv.y) : mix(u_min, u_max, v_uv.y);
  float bin = clamp(floor(hz / u_binHz + 0.5), 0.0, u_bins - 1.0);
  float db = texelFetch(u_frames, ivec2(int(column), int(bin)), 0).r;
  float v = clamp((db - u_floor) / (u_ceiling - u_floor), 0.0, 1.0);
  vec3 shade = u_slate > 0.5
    ? (v < 0.5 ? mix(u_paper, u_mid, v * 2.0) : mix(u_mid, u_ink, v * 2.0 - 1.0))
    : mix(u_paper, u_ink, v);
  color = vec4(shade, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not create a shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error');
  return shader;
}

/**
 * Scrolling spectrogram. Every frame becomes one column of a float texture
 * used as a ring: nothing is shifted, the shader starts reading at the oldest
 * column. The frequency axis, log or linear, is worked out per pixel in the
 * shader, so the stored frames stay linear. A copy of the frames is kept on
 * the CPU for reading values under the pointer and for PNG export.
 */
export class Waterfall {
  readonly columns: number;
  bins = 0;
  sampleRate = 48_000;
  /** Seconds between two columns. */
  secondsPerColumn = 0;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};
  private history = new Float32Array(0);
  private next = 0;

  constructor(canvas: HTMLCanvasElement, columns = 1024) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.canvas = canvas;
    this.gl = gl;
    this.columns = columns;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Link error');
    this.program = program;
    for (const name of ['u_frames', 'u_head', 'u_columns', 'u_bins', 'u_binHz', 'u_min', 'u_max', 'u_log', 'u_floor', 'u_ceiling', 'u_slate', 'u_paper', 'u_ink', 'u_mid']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.texture = gl.createTexture();
  }

  /** Starts an empty waterfall for frames of `bins` bins from audio at `sampleRate`. */
  configure(bins: number, sampleRate: number, hop: number): void {
    const gl = this.gl;
    this.bins = bins;
    this.sampleRate = sampleRate;
    this.secondsPerColumn = hop / sampleRate;
    this.history = new Float32Array(this.columns * bins).fill(EMPTY_DB);
    this.next = 0;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // Width is time, height is frequency; texelFetch needs no filtering.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, this.columns, bins, 0, gl.RED, gl.FLOAT, this.columnMajorToTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private columnMajorToTexture(): Float32Array {
    // The texture is stored row by row (one row per bin), the history column by column.
    const data = new Float32Array(this.columns * this.bins);
    for (let column = 0; column < this.columns; column++) {
      for (let bin = 0; bin < this.bins; bin++) data[bin * this.columns + column] = this.history[column * this.bins + bin]!;
    }
    return data;
  }

  push(frame: Float32Array): void {
    if (frame.length !== this.bins) return;
    const gl = this.gl;
    this.history.set(frame, this.next * this.bins);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, this.next, 0, 1, this.bins, gl.RED, gl.FLOAT, frame);
    this.next = (this.next + 1) % this.columns;
  }

  /** The frequencies shown, bottom to top. */
  range(scale: AxisScale): FrequencyRange {
    const nyquist = this.sampleRate / 2;
    return scale === 'log' ? { min: LOG_MIN_HZ, max: nyquist, scale } : { min: 0, max: nyquist, scale };
  }

  /** Column index in the history for a position from 0 (oldest) to 1 (now). */
  private columnAt(x: number): number {
    const offset = Math.min(this.columns - 1, Math.max(0, Math.floor(x * this.columns)));
    return (this.next + offset) % this.columns;
  }

  private binAt(hz: number): number {
    return Math.min(this.bins - 1, Math.max(0, Math.round(hz / (this.sampleRate / 2 / this.bins))));
  }

  /** What is under a point of the waterfall, x and y from 0 to 1, y up. */
  valueAt(x: number, y: number, scale: AxisScale): { hz: number; db: number; secondsAgo: number } {
    const hz = frequencyAt(this.range(scale), y);
    const db = this.history[this.columnAt(x) * this.bins + this.binAt(hz)] ?? EMPTY_DB;
    return { hz, db, secondsAgo: (1 - x) * this.columns * this.secondsPerColumn };
  }

  /** The newest frame, or null before the first one. */
  latest(): Float32Array | null {
    if (this.bins === 0) return null;
    const column = (this.next - 1 + this.columns) % this.columns;
    const frame = this.history.subarray(column * this.bins, (column + 1) * this.bins);
    return frame[0] === EMPTY_DB ? null : frame;
  }

  /** The whole waterfall as pixels, one pixel per column, `height` rows on the chosen axis. */
  toImageData(look: WaterfallLook, height = 1024): ImageData {
    const image = new ImageData(this.columns, height);
    const range = this.range(look.scale);
    const bins = new Int32Array(height);
    for (let row = 0; row < height; row++) bins[row] = this.binAt(frequencyAt(range, 1 - row / (height - 1)));
    for (let x = 0; x < this.columns; x++) {
      const column = this.columnAt((x + 0.5) / this.columns);
      for (let row = 0; row < height; row++) {
        const [r, g, b] = shade(this.history[column * this.bins + bins[row]!]!, look);
        const index = (row * this.columns + x) * 4;
        image.data[index] = r;
        image.data[index + 1] = g;
        image.data[index + 2] = b;
        image.data[index + 3] = 255;
      }
    }
    return image;
  }

  /** Matches the drawing buffer to the canvas size on screen. */
  resize(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  draw(look: WaterfallLook): void {
    if (this.bins === 0) return;
    const gl = this.gl;
    const u = this.uniforms;
    const range = this.range(look.scale);
    const unit = (c: Rgb): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(u.u_frames!, 0);
    gl.uniform1f(u.u_head!, this.next);
    gl.uniform1f(u.u_columns!, this.columns);
    gl.uniform1f(u.u_bins!, this.bins);
    gl.uniform1f(u.u_binHz!, this.sampleRate / 2 / this.bins);
    gl.uniform1f(u.u_min!, range.min);
    gl.uniform1f(u.u_max!, range.max);
    gl.uniform1f(u.u_log!, look.scale === 'log' ? 1 : 0);
    gl.uniform1f(u.u_floor!, look.floor);
    gl.uniform1f(u.u_ceiling!, look.ceiling);
    gl.uniform1f(u.u_slate!, look.colormap === 'slate' ? 1 : 0);
    gl.uniform3fv(u.u_paper!, unit(look.paper));
    gl.uniform3fv(u.u_ink!, unit(look.ink));
    gl.uniform3fv(u.u_mid!, unit(look.slate));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
