// A living field of dots: the squared-paper grid of the first screen, laid down
// as a surface in perspective. It rolls slowly on its own, swells under the
// pointer, sends a ring out from a click or a tap, and now and then a point of
// light runs along a row or a column, the way a request runs through a system.
//
// One draw call of GL points, no libraries. The canvas is created once and moved
// between page slots, because the sections around it are re-rendered as strings.

export interface FieldOptions {
  /** 'auto' follows the page theme; 'dark' is for a panel that is dark in both themes. */
  scheme: 'auto' | 'dark';
  /** Vertical shift of the horizon in clip units. Negative lowers it. */
  shift: number;
  /** Points across and in depth. */
  cols: number;
  rows: number;
}

export interface Field {
  readonly el: HTMLCanvasElement;
  /** Draw one frame if the field is on screen. `now` is in milliseconds. */
  frame(now: number): void;
  /** Re-read the page theme. */
  recolor(): void;
  /** How far the page has moved past the field, 0..1. */
  scroll: number;
}

// Camera and surface. The same numbers drive the shader and the pointer ray.
const CAM_H = 3.4;
const PITCH = 0.34;
const FOCAL = 1.7;
const Z0 = 1.6;
const Z1 = 36;
const SPREAD0 = 9;
const SPREAD1 = 1.9;
const RIPPLES = 3;

const f = (n: number) => n.toFixed(4);

const VERT = `
attribute vec2 a_uv;
uniform float u_t;
uniform float u_aspect;
uniform float u_dpr;
uniform float u_shift;
uniform float u_ptr;
uniform vec2 u_p;
uniform vec2 u_grid;
uniform vec4 u_rip[${RIPPLES}];
varying float v_a;
varying float v_g;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

void main() {
  float z = mix(${f(Z0)}, ${f(Z1)}, pow(a_uv.y, 1.5));
  float x = (a_uv.x - 0.5) * (${f(SPREAD0)} + ${f(SPREAD1)} * z);
  float t = u_t;

  float h = 0.62 * sin(x * 0.33 + t * 0.32) * cos(z * 0.27 - t * 0.22)
          + 0.30 * sin(x * 0.80 - z * 0.52 + t * 0.55)
          + 0.14 * sin(z * 1.15 + t * 0.80 + x * 0.25);
  float g = smoothstep(0.15, 0.95, h) * 0.9;

  float d = length(vec2(x, z) - u_p);
  float swell = exp(-d * d / 7.0) * u_ptr;
  h += swell * 1.25;
  g += swell;

  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = u_rip[i];
    float age = t - r.z;
    if (age > 0.0 && age < 6.0) {
      float dd = length(vec2(x, z) - r.xy);
      float ring = exp(-pow((dd - age * 6.5) / 1.2, 2.0)) * exp(-age * 0.75) * r.w;
      h += ring * 0.9;
      g += ring * 1.3;
    }
  }

  // Points of light that travel along some rows and some columns.
  float row = floor(a_uv.y * u_grid.y);
  float hr = hash(row + 3.0);
  float dir = hr > 0.95 ? -1.0 : 1.0;
  float pk = step(0.90, hr) * smoothstep(0.955, 1.0, fract(a_uv.x * 1.3 + dir * t * (0.035 + 0.05 * hash(row + 9.0)) + hr * 7.0));
  float col = floor(a_uv.x * u_grid.x);
  float hc = hash(col + 17.0);
  pk += step(0.95, hc) * smoothstep(0.95, 1.0, fract(a_uv.y - t * (0.03 + 0.04 * hash(col + 5.0)) + hc * 5.0));
  g += pk * 1.2;

  vec3 rel = vec3(x, h - ${f(CAM_H)}, z);
  float cp = ${f(Math.cos(PITCH))};
  float sp = ${f(Math.sin(PITCH))};
  float vz = -rel.y * sp + rel.z * cp;
  float vy = rel.y * cp + rel.z * sp;

  if (vz < 0.2) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    v_a = 0.0;
    v_g = 0.0;
    return;
  }

  gl_Position = vec4(rel.x * ${f(FOCAL)} / u_aspect, vy * ${f(FOCAL)} + u_shift * vz, 0.0, vz);
  gl_PointSize = clamp(u_dpr * (10.0 + 16.0 * min(g, 1.2)) / vz, 1.2 * u_dpr, 9.0 * u_dpr);

  float fog = smoothstep(${f(Z1)}, ${f(Z1 * 0.45)}, z) * smoothstep(${f(Z0)}, ${f(Z0 + 1.4)}, z);
  float edge = smoothstep(0.5, 0.34, abs(a_uv.x - 0.5));
  v_a = fog * edge;
  v_g = clamp(g, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform vec3 u_base;
uniform vec3 u_acc;
uniform float u_ba;
uniform float u_aa;
varying float v_a;
varying float v_g;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float m = smoothstep(0.5, 0.28, d);
  float a = m * v_a * mix(u_ba, u_aa, v_g);
  gl_FragColor = vec4(mix(u_base, u_acc, v_g) * a, a);
}`;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255) as Rgb;

const SCHEMES = {
  light: { base: rgb('#33406b'), acc: rgb('#1d4ed8'), ba: 0.5, aa: 1 },
  dark: { base: rgb('#a9b6da'), acc: rgb('#9cc2ff'), ba: 0.62, aa: 1 },
};

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
}

export function createField(opts: FieldOptions): Field | null {
  const el = document.createElement('canvas');
  el.className = 'fx-field';
  const gl = el.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const count = opts.cols * opts.rows;
  const uv = new Float32Array(count * 2);
  for (let r = 0, i = 0; r < opts.rows; r++) {
    for (let c = 0; c < opts.cols; c++) {
      uv[i++] = (c + 0.5) / opts.cols;
      uv[i++] = (r + 0.5) / opts.rows;
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_uv');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(prog, name);
  const U = {
    t: u('u_t'),
    aspect: u('u_aspect'),
    dpr: u('u_dpr'),
    shift: u('u_shift'),
    ptr: u('u_ptr'),
    p: u('u_p'),
    grid: u('u_grid'),
    rip: u('u_rip'),
    base: u('u_base'),
    acc: u('u_acc'),
    ba: u('u_ba'),
    aa: u('u_aa'),
  };
  gl.uniform2f(U.grid, opts.cols, opts.rows);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let alive = true;
  let visible = false;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let aspect = 1;

  // Pointer on the surface, eased toward its target so the swell glides.
  const target = { x: 0, z: 12, on: 0 };
  const ptr = { x: 0, z: 12, on: 0 };
  const ripples = new Float32Array(RIPPLES * 4);
  let nextRipple = 0;
  let clock = 0;
  let idleAt = 2.5;

  function recolor(): void {
    const dark = opts.scheme === 'dark' || document.documentElement.dataset.theme === 'dark';
    const s = dark ? SCHEMES.dark : SCHEMES.light;
    gl!.uniform3fv(U.base, s.base);
    gl!.uniform3fv(U.acc, s.acc);
    gl!.uniform1f(U.ba, s.ba);
    gl!.uniform1f(U.aa, s.aa);
  }

  function resize(): void {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    width = w;
    height = h;
    aspect = w / h;
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
    gl!.viewport(0, 0, el.width, el.height);
  }

  /** Where a ray through a point of the canvas meets the resting surface. */
  function hit(clientX: number, clientY: number, shift: number): { x: number; z: number } | null {
    const rect = el.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const vx = (nx * aspect) / FOCAL;
    const vy = (ny - shift) / FOCAL;
    const dy = vy * Math.cos(PITCH) - Math.sin(PITCH);
    const dz = vy * Math.sin(PITCH) + Math.cos(PITCH);
    if (dy > -0.02) return null;
    const k = Math.min(CAM_H / -dy, 60);
    return { x: vx * k, z: dz * k };
  }

  function ripple(x: number, z: number, strength: number): void {
    const i = nextRipple * 4;
    ripples[i] = x;
    ripples[i + 1] = z;
    ripples[i + 2] = clock;
    ripples[i + 3] = strength;
    nextRipple = (nextRipple + 1) % RIPPLES;
  }

  const field: Field = {
    el,
    scroll: 0,
    recolor,
    frame(now: number): void {
      if (!alive || !visible) return;
      if (el.clientWidth !== width || el.clientHeight !== height) resize();
      if (!width) return;
      clock = now / 1000;

      ptr.x += (target.x - ptr.x) * 0.08;
      ptr.z += (target.z - ptr.z) * 0.08;
      ptr.on += (target.on - ptr.on) * 0.06;

      // Left alone, the surface still gets a ring now and then.
      if (clock > idleAt) {
        idleAt = clock + 5 + Math.random() * 4;
        ripple((Math.random() - 0.5) * 22, 6 + Math.random() * 14, 0.7);
      }

      gl!.uniform1f(U.t, clock);
      gl!.uniform1f(U.aspect, aspect);
      gl!.uniform1f(U.dpr, dpr);
      gl!.uniform1f(U.shift, opts.shift - field.scroll * 0.45);
      gl!.uniform1f(U.ptr, ptr.on);
      gl!.uniform2f(U.p, ptr.x, ptr.z);
      gl!.uniform4fv(U.rip, ripples);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
      gl!.drawArrays(gl!.POINTS, 0, count);
    },
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (!visible || e.pointerType !== 'mouse') return;
      const p = hit(e.clientX, e.clientY, opts.shift - field.scroll * 0.45);
      if (p) {
        target.x = p.x;
        target.z = p.z;
        target.on = 1;
      } else {
        target.on = 0;
      }
    },
    { passive: true },
  );
  document.documentElement.addEventListener('mouseleave', () => (target.on = 0));
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!visible) return;
      const p = hit(e.clientX, e.clientY, opts.shift - field.scroll * 0.45);
      if (p) {
        ripple(p.x, p.z, 1);
        idleAt = clock + 6;
      }
    },
    { passive: true },
  );

  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(el);
  el.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    alive = false;
    el.classList.add('is-lost');
  });

  recolor();
  return field;
}
