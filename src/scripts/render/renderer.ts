import { VERT, SCENE, CELL, COMPOSE } from './shaders';

const SPIN = [1, 0, 0, 0, 0, 1, 0, 0];
const SWAY_BASE = [0, 0, -0.35, 0.3, -0.25, 0.4, 0, 0];
const BAND_ROWS = 32;
const BAND_COLS = 256;
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface TypeEl {
  el: HTMLElement;
  words: HTMLElement[];
  band: number;
  font: string;
  stretch: CanvasFontStretch;
  spacing: string;
  asc: number;
  t0: number;
}

// Starts compiling and linking; with KHR_parallel_shader_compile the wait happens off the main thread.
async function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  const ts = performance.now();
  const p = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (location.search.includes('perf')) console.log('compile sync', Math.round(performance.now() - ts), fs.length);
  if (ext) {
    const until = performance.now() + 8000;
    while (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR) && performance.now() < until) {
      await new Promise((r) => setTimeout(r, 32));
    }
  }
  const tl = performance.now();
  const linked = gl.getProgramParameter(p, gl.LINK_STATUS);
  if (location.search.includes('perf')) console.log('link status wait', Math.round(performance.now() - tl), fs.length);
  if (!linked) {
    const logs = gl.getAttachedShaders(p)!.map((sh) => gl.getShaderInfoLog(sh)).join(' ');
    throw new Error(`${gl.getProgramInfoLog(p)} ${logs}`);
  }
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

function tex(gl: WebGL2RenderingContext, filter: number = gl.NEAREST) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function rotation(yaw: number, pitch: number) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // column-major mat3 for R = Rx(pitch) * Ry(yaw)
  return new Float32Array([cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
}

export async function startRenderer(canvas: HTMLCanvasElement, opts: { reduced: boolean }) {
  const root = document.documentElement;
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('webgl2 unavailable');
  // a CPU rasteriser cannot ray-march this at interactive rates; show the still instead
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const force = new URLSearchParams(location.search).has('forcegl');
  if (!force && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) throw new Error(`software renderer: ${gpu}`);

  performance.mark('gl:start');
  const [code] = await Promise.all([
    fetch('/glyphs/code.txt').then((r) => r.text()),
    document.fonts.load('10px "Fragment Mono"'),
    document.fonts.load('850 100px "Archivo"'),
  ]);

  // The hero only needs the first object, so a one-object program starts drawing quickly while
  // the full program (every object, so morphs work) finishes compiling in parallel.
  performance.mark('gl:loaded');
  const t0 = performance.now();
  const fullP = compile(gl, VERT, SCENE.replace('//DEFINES', '#define FULL 1'));
  let [scene, cellP, compose] = await Promise.all([compile(gl, VERT, SCENE), compile(gl, VERT, CELL), compile(gl, VERT, COMPOSE)]);
  fullP.then((p) => {
    scene = p;
    if (location.search.includes('perf')) console.log('full compile', Math.round(performance.now() - t0));
  });
  performance.mark('gl:compiled');
  if (location.search.includes('perf')) console.log('compile', Math.round(performance.now() - t0));

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // code streams: one band of 256 x 32 characters per object
  const bands = Math.floor(code.length / (BAND_COLS * BAND_ROWS));
  const bytes = new Uint8Array(BAND_COLS * BAND_ROWS * bands);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.max(0, Math.min(94, code.charCodeAt(i) - 32));
  const codeTex = tex(gl);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, BAND_COLS, BAND_ROWS * bands, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
  const denseTex = tex(gl);

  const atlasTex = tex(gl);
  const densTex = tex(gl);
  const sceneTex = tex(gl);
  const cellTex = tex(gl);
  const maskTex = tex(gl);
  const fbo = gl.createFramebuffer();
  const cellFbo = gl.createFramebuffer();
  const mask = document.createElement('canvas');
  // CPU-backed so uploading it to WebGL every frame does not wait on a GPU readback
  const mctx = mask.getContext('2d', { willReadFrequently: true })!;

  let dpr = 1, W = 0, H = 0, cw = 0, ch = 0, cols = 0, rows = 0, vw = 0, vh = 0;

  function buildAtlas() {
    const a = document.createElement('canvas');
    a.width = cw * 16;
    a.height = ch * 6;
    const c = a.getContext('2d', { willReadFrequently: true })!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, a.width, a.height);
    c.fillStyle = '#fff';
    c.font = `${Math.round(ch * 0.78)}px "Fragment Mono", monospace`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < 95; i++) {
      c.fillText(String.fromCharCode(32 + i), (i % 16) * cw + cw / 2, Math.floor(i / 16) * ch + ch * 0.54);
    }
    gl!.bindTexture(gl!.TEXTURE_2D, atlasTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, a);
    // ink density of each glyph, so luminance can choose characters by how much white they put down
    const px = c.getImageData(0, 0, a.width, a.height).data;
    const ink = new Float32Array(96);
    for (let i = 0; i < 95; i++) {
      const x0 = (i % 16) * cw, y0 = Math.floor(i / 16) * ch;
      let sum = 0;
      for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) sum += px[(y * a.width + x) * 4];
      ink[i] = sum;
    }
    const max = Math.max(...ink);
    const d = new Uint8Array(96).map((_, i) => Math.round((ink[i] / max) * 255));
    gl!.bindTexture(gl!.TEXTURE_2D, densTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R8, 96, 1, 0, gl!.RED, gl!.UNSIGNED_BYTE, d);
    // letters draw from each band with only its high-ink characters kept, so their fill is even
    const band = BAND_COLS * BAND_ROWS;
    const dense = new Uint8Array(bytes.length);
    for (let b = 0; b < bands; b++) {
      const keep: number[] = [];
      for (let i = b * band; i < (b + 1) * band; i++) if (d[bytes[i]] >= 150) keep.push(bytes[i]);
      if (!keep.length) keep.push(3);
      for (let i = 0; i < band; i++) dense[b * band + i] = keep[i % keep.length];
    }
    gl!.bindTexture(gl!.TEXTURE_2D, denseTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R8, BAND_COLS, BAND_ROWS * bands, 0, gl!.RED, gl!.UNSIGNED_BYTE, dense);
  }

  // type: headings drawn into the glyph field at their real CSS positions
  const types: TypeEl[] = [...document.querySelectorAll<HTMLElement>('[data-gtype]')].map((el) => ({
    el,
    words: [...el.querySelectorAll<HTMLElement>('.gw')],
    band: Number(el.dataset.band ?? 0),
    font: '',
    stretch: 'normal',
    spacing: '0px',
    asc: 0,
    t0: opts.reduced ? -1e9 : 0,
  }));
  const slots = [...document.querySelectorAll<HTMLElement>('[data-obj]')].map((el) => ({ el, obj: Number(el.dataset.obj) }));

  function measureTypes() {
    for (const t of types) {
      const cs = getComputedStyle(t.el);
      t.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const st = Number.parseFloat(cs.fontStretch);
      t.stretch = st <= 63 ? 'extra-condensed' : st <= 76 ? 'condensed' : st <= 88 ? 'semi-condensed' : 'normal';
      t.spacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      mctx.font = t.font;
      mctx.fontStretch = t.stretch;
      t.asc = mctx.measureText('Hg').fontBoundingBoxAscent;
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 640 ? 1.5 : 2);
    vw = window.innerWidth;
    vh = window.innerHeight;
    W = Math.round(vw * dpr);
    H = Math.round(vh * dpr);
    canvas.width = W;
    canvas.height = H;
    // fine cells: dense enough for solid shading, still crisp single characters at device resolution
    const small = vw < 640;
    cw = Math.max(4, Math.round((small ? 3 : 4) * dpr));
    ch = Math.max(7, Math.round((small ? 5.5 : 7) * dpr));
    cols = Math.ceil(W / cw);
    rows = Math.ceil(H / ch);
    gl!.bindTexture(gl!.TEXTURE_2D, sceneTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, cols, rows, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, sceneTex, 0);
    gl!.bindTexture(gl!.TEXTURE_2D, cellTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, cols, rows, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, cellFbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, cellTex, 0);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    mask.width = cols;
    mask.height = rows;
    buildAtlas();
    measureTypes();
    dirty = true;
  }

  function drawMask(now: number) {
    let animating = false;
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, cols, rows);
    if (noType) types.length = 0;
    mctx.setTransform(dpr / cw, 0, 0, dpr / ch, 0, 0);
    mctx.textBaseline = 'alphabetic';
    for (const t of types) {
      const r = t.el.getBoundingClientRect();
      if (r.bottom < -40 || r.top > vh + 40) continue;
      if (t.t0 === 0 && r.top < vh * 0.92) t.t0 = now;
      const reveal = t.t0 === 0 ? 0 : ease((now - t.t0) / 1100);
      if (t.t0 !== 0 && reveal < 1) animating = true;
      if (reveal <= 0) continue;
      mctx.font = t.font;
      mctx.fontStretch = t.stretch;
      mctx.letterSpacing = t.spacing;
      const g = t.band * 32;
      // R: letter coverage times the reveal
      mctx.fillStyle = `rgb(${Math.round(255 * reveal)}, ${g}, 0)`; // alpha carries coverage
      for (const w of t.words) {
        const wr = w.getBoundingClientRect();
        mctx.fillText(w.textContent ?? '', wr.left, wr.top + t.asc);
      }
    }
    gl!.bindTexture(gl!.TEXTURE_2D, maskTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, mask);
    return animating;
  }

  const forcedParam = new URLSearchParams(location.search).get('obj');
  const forced = import.meta.env.DEV && forcedParam !== null ? Number(forcedParam) : null;

  function slotState() {
    const c = slots.map((s) => {
      const r = s.el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, rad: Math.min(r.width, r.height) / 2, obj: s.obj };
    });
    const vc = vh * 0.5;
    let i = 0;
    for (let k = 0; k < c.length; k++) if (c[k].y <= vc) i = k;
    const a = c[i];
    const b = c[Math.min(i + 1, c.length - 1)];
    const t = b === a || b.y === a.y ? 0 : (vc - a.y) / (b.y - a.y);
    const sm = Math.max(0, Math.min(1, smooth(0.32, 0.68, t)));
    // with reduced motion the object snaps from one project to the next instead of morphing
    const m = opts.reduced ? (sm < 0.5 ? 0 : 1) : sm;
    if (forced !== null) return { x: c[0].x, y: c[0].y, rad: c[0].rad, A: forced, B: forced, mix: 0 };
    // stacked layouts put text between the slots, so the object stays inside the nearest slot instead of travelling
    if (vw < 1024) {
      const n = c.reduce((best, s) => (Math.abs(s.y - vc) < Math.abs(best.y - vc) ? s : best), c[0]);
      return { x: n.x, y: n.y, rad: n.rad, A: n.obj, B: n.obj, mix: 0 };
    }
    return {
      x: a.x + (b.x - a.x) * m,
      y: a.y + (b.y - a.y) * m,
      rad: a.rad + (b.rad - a.rad) * m,
      A: a.obj,
      B: b.obj,
      mix: a.obj === b.obj ? 0 : m,
    };
  }

  const noType = import.meta.env.DEV && new URLSearchParams(location.search).has('notype');
  // dev only: light the source code around the object, used to render the still fallback
  const glow = import.meta.env.DEV && new URLSearchParams(location.search).has('glow');

  // input
  const mouse = { x: -1e4, y: -1e4, s: 0, last: 0, tx: 0, ty: 0 };
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.last = performance.now();
      mouse.tx = (e.clientX / vw - 0.5) * 2;
      mouse.ty = (e.clientY / vh - 0.5) * 2;
      if (opts.reduced) request();
    },
    { passive: true },
  );

  let dirty = true;
  let yaw = 0.6, pitch = 0, fade = opts.reduced ? 1 : 0, start = performance.now(), lastT = start;
  let raf = 0;
  let typeAnimating = true;
  let frameCount = 0;

  let lastDraw = 0;
  function frame(now: number) {
    raf = 0;
    // phones draw at 30 fps: half the GPU work and battery, and the motion is slow enough not to show it
    if (!opts.reduced && running && !dirty && !typeAnimating && vw < 640 && now - lastDraw < 30) {
      raf = requestAnimationFrame(frame);
      return;
    }
    lastDraw = now;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const time = opts.reduced ? 2.0 : (now - start) / 1000;
    fade = opts.reduced ? 1 : Math.min(1, fade + dt / 0.9);

    const idle = now - mouse.last > 2200;
    mouse.s += ((idle ? 0 : 1) - mouse.s) * Math.min(1, dt * 4);
    if (!opts.reduced) yaw += dt * 0.28;
    const targetPitch = mouse.ty * 0.35;
    pitch += (targetPitch - pitch) * Math.min(1, dt * 3);
    const yawOff = mouse.tx * 0.5;

    if (dirty || typeAnimating) {
      typeAnimating = drawMask(now);
      dirty = false;
    }
    const s = slotState();

    gl!.disable(gl!.BLEND);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fbo);
    gl!.viewport(0, 0, cols, rows);
    gl!.useProgram(scene.p);
    gl!.uniform2f(scene.u.uCell, cw, ch);
    gl!.uniform4f(scene.u.uSlot, s.x * dpr, H - s.y * dpr, s.rad * dpr, 1);
    gl!.uniform1i(scene.u.uA, s.A);
    gl!.uniform1i(scene.u.uB, s.B);
    gl!.uniform1f(scene.u.uMix, s.mix);
    gl!.uniform1f(scene.u.uTime, time);
    gl!.uniform1i(scene.u.uZero, 0);
    // round objects spin; flat ones (RAM, lock, keys, city, lid) sway so they never turn edge-on
    const spinA = SPIN[s.A] ? yaw : SWAY_BASE[s.A] + 0.55 * Math.sin(yaw * 1.3);
    const spinB = SPIN[s.B] ? yaw : SWAY_BASE[s.B] + 0.55 * Math.sin(yaw * 1.3);
    gl!.uniformMatrix3fv(scene.u.uRot, false, rotation(spinA + (spinB - spinA) * s.mix + yawOff, pitch));
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    const bind = (prog: { u: Record<string, WebGLUniformLocation | null> }, unit: number, t: WebGLTexture, name: string) => {
      gl!.activeTexture(gl!.TEXTURE0 + unit);
      gl!.bindTexture(gl!.TEXTURE_2D, t);
      gl!.uniform1i(prog.u[name], unit);
    };

    gl!.bindFramebuffer(gl!.FRAMEBUFFER, cellFbo);
    gl!.viewport(0, 0, cols, rows);
    gl!.useProgram(cellP.p);
    bind(cellP, 0, sceneTex, 'uScene');
    bind(cellP, 1, maskTex, 'uMask');
    bind(cellP, 2, codeTex, 'uCode');
    bind(cellP, 3, densTex, 'uDens');
    bind(cellP, 4, denseTex, 'uDense');
    gl!.uniform2f(cellP.u.uCell, cw, ch);
    gl!.uniform2f(cellP.u.uGrid, cols, rows);
    gl!.uniform1i(cellP.u.uBandA, s.A % bands);
    gl!.uniform1i(cellP.u.uBandB, s.B % bands);
    gl!.uniform1f(cellP.u.uMix, s.mix);
    gl!.uniform1f(cellP.u.uTime, time);
    gl!.uniform1i(cellP.u.uZero, 0);
    if (glow) gl!.uniform4f(cellP.u.uMouse, s.x * dpr, H - s.y * dpr, 1, s.rad * dpr * 0.8);
    else gl!.uniform4f(cellP.u.uMouse, mouse.x * dpr, H - mouse.y * dpr, opts.reduced ? 0 : mouse.s, 120 * dpr);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, W, H);
    gl!.useProgram(compose.p);
    bind(compose, 0, cellTex, 'uCells');
    bind(compose, 1, atlasTex, 'uAtlas');
    gl!.uniform2f(compose.u.uCell, cw, ch);
    gl!.uniform1f(compose.u.uFade, fade);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    if (location.search.includes('perf') && frameCount++ < 5) console.log('frame', Math.round(performance.now() - now));
    if (!opts.reduced && running) raf = requestAnimationFrame(frame);
    else if (typeAnimating) raf = requestAnimationFrame(frame);
  }

  let running = false;
  function request() {
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function run() {
    if (opts.reduced) return request();
    running = true;
    lastT = performance.now();
    request();
  }
  function pause() {
    running = false;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  resize();
  performance.mark('gl:resized');
  window.addEventListener('resize', () => {
    resize();
    request();
  });
  window.addEventListener(
    'scroll',
    () => {
      dirty = true;
      if (opts.reduced) request();
    },
    { passive: true },
  );
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : run()));
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    pause();
    root.classList.add('no-gl');
  });

  root.classList.add('gl-on');
  run();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    performance.mark('gl:first');
    performance.measure('gl load', 'gl:start', 'gl:loaded');
    performance.measure('gl compile', 'gl:loaded', 'gl:compiled');
    performance.measure('gl resize', 'gl:compiled', 'gl:resized');
    performance.measure('gl first frames', 'gl:resized', 'gl:first');
  }));
  return { pause, run };
}
