/**
 * The weather heatmap, as a WebGL layer inside the map.
 *
 * All 49 hours are uploaded once, as a 3D texture whose depth is time. Moving the slider changes
 * one number, the hour, and the graphics card blends between hours and places on its own. So the
 * slider costs the same whether the corridor is 50 miles long or 3,000.
 */

import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from 'maplibre-gl';

import type { RiskStarts, TripPlan } from '../../api/types';
import { RISK_LEVELS, type RiskColors } from '../../lib/risk';
import type { HeatmapLayer as Shown } from '../../state/view';
import type { WeatherField } from './field';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

export interface HeatmapContent {
  field: WeatherField;
  mask: HTMLCanvasElement;
  starts: TripPlan['risk_starts'];
}

const SHOWN: Record<Shown, [number, number, number]> = {
  risk: [1, 1, 1],
  wind: [1, 0, 0],
  rain: [0, 1, 0],
  snow: [0, 0, 1],
  off: [0, 0, 0],
};

/** Opacity at the start and end of each level. Calm weather should barely tint the map. */
const OPACITY: [number, number][] = [
  [0, 0.4],
  [0.6, 0.68],
  [0.7, 0.76],
  [0.78, 0.84],
  [0.86, 0.92],
];
const COLOR_STEPS = 256;
const FADE_MS = 400;

const UNIFORMS = [
  'u_matrix',
  'u_area',
  'u_weather',
  'u_corridor',
  'u_colors',
  'u_size',
  'u_hour',
  'u_wind_starts',
  'u_rain_starts',
  'u_snow_starts',
  'u_show',
  'u_opacity',
] as const;

interface Gpu {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  corners: WebGLVertexArrayObject;
  weather: WebGLTexture;
  corridor: WebGLTexture;
  colors: WebGLTexture;
}

export class HeatmapLayer implements CustomLayerInterface {
  readonly id = 'heatmap';
  readonly type = 'custom';
  readonly renderingMode = '2d';

  private map: MapLibreMap | null = null;
  private gpu: Gpu | null = null;
  private content: HeatmapContent | null = null;
  private colors: RiskColors;
  private hour = 0;
  private shown: Shown = 'risk';
  private appearedAt = 0;

  constructor(colors: RiskColors) {
    this.colors = colors;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.gpu = createGpu(gl);
    this.upload();
  }

  onRemove(): void {
    if (this.gpu) {
      const { gl, program, corners, weather, corridor, colors } = this.gpu;
      gl.deleteProgram(program);
      gl.deleteVertexArray(corners);
      for (const texture of [weather, corridor, colors]) gl.deleteTexture(texture);
    }
    this.gpu = null;
    this.map = null;
  }

  setContent(content: HeatmapContent | null): void {
    this.content = content;
    this.appearedAt = performance.now();
    this.upload();
    this.map?.triggerRepaint();
  }

  setHour(hour: number): void {
    this.hour = hour;
    if (this.content && this.shown !== 'off') this.map?.triggerRepaint();
  }

  setShown(shown: Shown): void {
    this.shown = shown;
    this.map?.triggerRepaint();
  }

  render(gl: WebGL2RenderingContext, { defaultProjectionData }: CustomRenderMethodInput): void {
    if (!this.gpu || !this.content || this.shown === 'off') return;
    const { program, uniforms: u, corners, weather, corridor, colors } = this.gpu;
    const { field, starts } = this.content;
    const age = Math.min(1, (performance.now() - this.appearedAt) / FADE_MS);

    gl.useProgram(program);
    gl.uniformMatrix4fv(u.u_matrix, false, new Float32Array(defaultProjectionData.mainMatrix));
    gl.uniform4f(
      u.u_area,
      field.x,
      field.y,
      field.x + (field.width - 1) * field.step,
      field.y + (field.height - 1) * field.step,
    );
    gl.uniform3f(u.u_size, field.width, field.height, field.hours);
    gl.uniform1f(u.u_hour, Math.min(this.hour, field.hours - 1));
    gl.uniform4fv(u.u_wind_starts, starts.wind_mph satisfies RiskStarts);
    gl.uniform4fv(u.u_rain_starts, starts.rain_in_per_hr);
    gl.uniform4fv(u.u_snow_starts, starts.snow_in_per_hr);
    gl.uniform3fv(u.u_show, SHOWN[this.shown]);
    gl.uniform1f(u.u_opacity, age);

    bind(gl, 0, gl.TEXTURE_3D, weather, u.u_weather);
    bind(gl, 1, gl.TEXTURE_2D, corridor, u.u_corridor);
    bind(gl, 2, gl.TEXTURE_2D, colors, u.u_colors);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(corners);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    if (age < 1) this.map?.triggerRepaint();
  }

  private upload(): void {
    if (!this.gpu || !this.content) return;
    const { gl, weather, corridor, colors } = this.gpu;
    const { field, mask } = this.content;

    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    gl.bindTexture(gl.TEXTURE_3D, weather);
    smooth(gl, gl.TEXTURE_3D);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA16F, // half precision, because phones cannot blend full-precision textures
      field.width,
      field.height,
      field.hours,
      0,
      gl.RGBA,
      gl.FLOAT,
      field.values,
    );

    gl.bindTexture(gl.TEXTURE_2D, corridor);
    smooth(gl, gl.TEXTURE_2D);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, mask);

    gl.bindTexture(gl.TEXTURE_2D, colors);
    smooth(gl, gl.TEXTURE_2D);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      COLOR_STEPS,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      colorScale(this.colors),
    );
  }
}

/** One row of colours, a fifth of it for each risk level, getting denser within each. */
function colorScale(colors: RiskColors): Uint8Array {
  const scale = new Uint8Array(COLOR_STEPS * 4);
  for (let i = 0; i < COLOR_STEPS; i++) {
    const index = ((i + 0.5) / COLOR_STEPS) * RISK_LEVELS.length;
    const level = Math.floor(index);
    const [from, to] = OPACITY[level] ?? [0, 0];
    const opacity = from + (to - from) * (index - level);
    scale.set([...parseHex(colors[RISK_LEVELS[level] ?? 'low']), Math.round(opacity * 255)], i * 4);
  }
  return scale;
}

function parseHex(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function createGpu(gl: WebGL2RenderingContext): Gpu {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('The graphics card refused to create a shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'A heatmap shader did not compile');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // freed together with the program
  }
  gl.linkProgram(program);

  const corners = gl.createVertexArray();
  gl.bindVertexArray(corners);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'a_corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  return {
    gl,
    program,
    uniforms: Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
    ) as Gpu['uniforms'],
    corners,
    weather: gl.createTexture(),
    corridor: gl.createTexture(),
    colors: gl.createTexture(),
  };
}

function bind(
  gl: WebGL2RenderingContext,
  unit: number,
  target: GLenum,
  texture: WebGLTexture,
  uniform: WebGLUniformLocation | null,
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(target, texture);
  gl.uniform1i(uniform, unit);
}

/** Blend between texels, and stretch the outermost ones at the edges. */
function smooth(gl: WebGL2RenderingContext, target: GLenum): void {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
}
