/**
 * The wind as streaks that drift over the map, so that a driver sees whether it comes from the side.
 *
 * A few hundred streaks are moved here and drawn by the graphics card in one call. They only exist
 * while the wind is shown, so nothing is drawn, or uses the battery, for the other layers.
 */

import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from 'maplibre-gl';

import { toMercator } from '../../lib/geo';
import { cellsWithin, drift, newSpark, type Spark, type WindField } from './flow';

const STREAKS = 700;
/** Two triangles, each corner with a place and an opacity. */
const CORNERS = 6;
const VALUES = 3;
const WIDTH_PIXELS = 1.8;
/** A tab that was in the background must not send every streak across the map at once. */
const LONGEST_STEP = 0.05;
const LOOK_AGAIN_MS = 400;

const VERTEX_SHADER = `#version 300 es
uniform mat4 u_matrix;
in vec3 a_corner;      // x and y on the map's unit square, and opacity
out float v_opacity;

void main() {
  v_opacity = a_corner.z;
  gl_Position = u_matrix * vec4(a_corner.xy, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform vec3 u_color;
in float v_opacity;
out vec4 o_color;

void main() {
  o_color = vec4(u_color * v_opacity, v_opacity);
}`;

interface Gpu {
  program: WebGLProgram;
  corners: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  matrix: WebGLUniformLocation | null;
  color: WebGLUniformLocation | null;
}

export class WindLayer implements CustomLayerInterface {
  readonly id = 'wind';
  readonly type = 'custom';
  readonly renderingMode = '2d';

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private gpu: Gpu | null = null;
  private field: WindField | null = null;
  private sparks: Spark[] = [];
  /** Where new streaks start: the squares on screen, looked up again a few times a second. */
  private cells: number[] = [];
  private cellsAt = -Infinity;
  private isShown = false;
  private hour = 0;
  private lastFrame = 0;
  private readonly vertices = new Float32Array(STREAKS * CORNERS * VALUES);
  private readonly isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly color: [number, number, number]) {}

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl;
    this.gpu = createGpu(gl);
  }

  onRemove(): void {
    if (this.gl && this.gpu) {
      this.gl.deleteProgram(this.gpu.program);
      this.gl.deleteVertexArray(this.gpu.corners);
      this.gl.deleteBuffer(this.gpu.buffer);
    }
    this.map = this.gl = this.gpu = null;
  }

  setField(field: WindField | null): void {
    this.field = field;
    this.cellsAt = -Infinity;
    this.sparks = field ? Array.from({ length: STREAKS }, () => newSpark(field)) : [];
    this.map?.triggerRepaint();
  }

  setShown(isShown: boolean): void {
    this.isShown = isShown;
    this.map?.triggerRepaint();
  }

  setHour(hour: number): void {
    this.hour = hour;
  }

  render(gl: WebGL2RenderingContext, { defaultProjectionData }: CustomRenderMethodInput): void {
    const { map, gpu, field } = this;
    if (!map || !gpu || !field || !this.isShown) return;
    const now = performance.now();
    const seconds = this.isStill ? 0 : Math.min(LONGEST_STEP, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (now - this.cellsAt > LOOK_AGAIN_MS) {
      const bounds = map.getBounds();
      this.cells = cellsWithin(field, {
        from: toMercator([bounds.getWest(), bounds.getNorth()]),
        to: toMercator([bounds.getEast(), bounds.getSouth()]),
      });
      this.cellsAt = now;
    }
    this.moveStreaks(field, seconds, 512 * 2 ** map.getZoom());

    gl.useProgram(gpu.program);
    gl.uniformMatrix4fv(gpu.matrix, false, new Float32Array(defaultProjectionData.mainMatrix));
    gl.uniform3fv(gpu.color, this.color);
    gl.bindVertexArray(gpu.corners);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices, gl.DYNAMIC_DRAW);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, STREAKS * CORNERS);
    gl.bindVertexArray(null);

    if (!this.isStill) map.triggerRepaint();
  }

  private moveStreaks(field: WindField, seconds: number, worldSize: number): void {
    this.sparks.forEach((spark, i) => {
      const wind = drift(spark, field, this.hour, seconds, worldSize);
      const at = i * CORNERS * VALUES;
      if (!wind) {
        this.sparks[i] = { ...newSpark(field, this.cells), age: 0 };
        this.vertices.fill(0, at, at + CORNERS * VALUES);
        return;
      }
      const mph = Math.hypot(wind.east, wind.south) || 1;
      const length = (5 + mph * 0.55) / worldSize;
      const [alongX, alongY] = [(wind.east / mph) * length, (wind.south / mph) * length];
      const half = WIDTH_PIXELS / 2 / worldSize;
      const [sideX, sideY] = [(-wind.south / mph) * half, (wind.east / mph) * half];
      // It fades in and out, and its tail is always faint.
      const life = spark.age / spark.life;
      const opacity = Math.min(1, life * 5, (1 - life) * 3) * Math.min(1, 0.35 + mph / 45);
      const { x, y } = spark;
      const [tailX, tailY] = [x - alongX, y - alongY];
      this.vertices.set(
        [
          ...[x + sideX, y + sideY, opacity],
          ...[x - sideX, y - sideY, opacity],
          ...[tailX + sideX, tailY + sideY, 0],
          ...[tailX + sideX, tailY + sideY, 0],
          ...[x - sideX, y - sideY, opacity],
          ...[tailX - sideX, tailY - sideY, 0],
        ],
        at,
      );
    });
  }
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
      throw new Error(gl.getShaderInfoLog(shader) ?? 'A wind shader did not compile');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // freed together with the program
  }
  gl.linkProgram(program);

  const corners = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(corners);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const corner = gl.getAttribLocation(program, 'a_corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, VALUES, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return {
    program,
    corners,
    buffer,
    matrix: gl.getUniformLocation(program, 'u_matrix'),
    color: gl.getUniformLocation(program, 'u_color'),
  };
}
