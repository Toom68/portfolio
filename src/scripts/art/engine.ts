import { VERT, CELL_FRAG, GLYPH_FRAG } from './shaders';
import { orcaMask, typeMask, glyphAtlas, ORCA_W, ORCA_H } from './masks';

const SOURCES = ['hero', 'council', 'skills', 'jobhire', 'cadence', 'sentinel'] as const;
const KINDS: Record<string, number> = { orca: 0, type: 1, council: 3, pod: 4, gate: 5, wave: 6, river: 7 };
const MAX = 6;
const STILL_TIME = 14.0;

interface Anchor {
  el: HTMLElement;
  kind: number;
  src: number;
  typeSlot: number;
  igniteAt: number;
}

export interface ArtOptions {
  canvas: HTMLCanvasElement;
  moving: () => boolean;
}

// Compile without blocking: with KHR_parallel_shader_compile the driver works on another thread
// and we poll for completion, so the page stays responsive while D3D/Metal translate the shaders.
async function program(gl: WebGL2RenderingContext, frag: string) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, frag);
  const p = gl.createProgram()!;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (ext) {
    while (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 40));
  }
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(p) || 'link');
  }
  const loc = new Map<string, WebGLUniformLocation | null>();
  return { p, u: (n: string) => (loc.has(n) ? loc.get(n)! : (loc.set(n, gl.getUniformLocation(p, n)), loc.get(n)!)) };
}

function texture(gl: WebGL2RenderingContext, opts: { mip?: boolean; nearest?: boolean } = {}) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  const min = opts.nearest ? gl.NEAREST : opts.mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, opts.nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

export async function startArt({ canvas, moving }: ArtOptions) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no webgl2');
  // A software rasteriser can't hold 60fps on a full-screen field; the stills look the same at rest.
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    throw new Error(`software renderer: ${renderer}`);
  }

  const [cellProg, glyphProg] = await Promise.all([program(gl, CELL_FRAG), program(gl, GLYPH_FRAG)]);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  await document.fonts.load('500 50px "Code"');
  const atlasTex = texture(gl, { mip: true });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphAtlas('"Code", monospace'));
  gl.generateMipmap(gl.TEXTURE_2D);

  const texts = await Promise.all(SOURCES.map((s) => fetch(`/code/${s}.txt`).then((r) => r.text())));
  const codeData = new Uint8Array(128 * 128 * SOURCES.length);
  texts.forEach((t, si) => {
    for (let i = 0; i < 128 * 128; i++) {
      const c = t.charCodeAt(i % t.length) - 32;
      codeData[si * 128 * 128 + i] = c >= 0 && c < 95 ? c : 0;
    }
  });
  const codeTex = texture(gl, { nearest: true });
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 128, 128 * SOURCES.length, 0, gl.RED, gl.UNSIGNED_BYTE, codeData);

  const orcaTex = texture(gl);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ORCA_W, ORCA_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, orcaMask());

  const typeTex = [texture(gl, { mip: true }), texture(gl, { mip: true })];
  const cellTex = texture(gl, { mip: true });
  const fbo = gl.createFramebuffer();

  const anchors: Anchor[] = [];
  let typeCount = 0;
  document.querySelectorAll<HTMLElement>('[data-art]').forEach((el) => {
    const kindName = el.dataset.art!;
    const kind = kindName === 'type' ? 1 + Math.min(typeCount, 1) : KINDS[kindName];
    const typeSlot = kindName === 'type' ? typeCount++ : -1;
    anchors.push({ el, kind, typeSlot, src: Math.max(0, SOURCES.indexOf((el.dataset.src ?? 'hero') as (typeof SOURCES)[number])), igniteAt: -1 });
  });

  const drawTypes = () => {
    for (const a of anchors) {
      if (a.typeSlot < 0) continue;
      gl.bindTexture(gl.TEXTURE_2D, typeTex[a.typeSlot]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, typeMask(a.el));
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  };

  let W = 0, H = 0, dpr = 1, cellCss = [8.5, 14], grid = [1, 1];
  const resize = () => {
    const mobile = window.innerWidth < 720;
    dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.5);
    cellCss = mobile ? [7, 11.5] : [8.5, 14];
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    grid = [Math.ceil(W / cellCss[0]), Math.ceil(H / cellCss[1])];
    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, grid[0], grid[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cellTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    drawTypes();
  };
  resize();

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const a = anchors.find((x) => x.el === e.target);
      if (a && e.isIntersecting && a.igniteAt < 0) a.igniteAt = performance.now();
    }
  }, { threshold: 0.2 });
  anchors.forEach((a) => io.observe(a.el));

  const mouse = { x: -1e4, y: -1e4, tx: -1e4, ty: -1e4 };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    mouse.tx = e.clientX; mouse.ty = e.clientY;
    if (mouse.x < -1e3) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
    if (!moving()) requestFrame();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse.tx = -1e4; mouse.ty = -1e4; mouse.x = -1e4; mouse.y = -1e4; });

  const rects = new Float32Array(MAX * 4);
  const kinds = new Int32Array(MAX);
  const srcs = new Int32Array(MAX);
  const ignites = new Float32Array(MAX);
  const start = performance.now();
  let frameCount = 0;

  const render = (now: number) => {
    const live = moving();
    const t = live ? (now - start) / 1000 + STILL_TIME * 0.3 : STILL_TIME;
    let n = 0;
    for (const a of anchors) {
      if (n >= MAX) break;
      const r = a.el.getBoundingClientRect();
      if (r.bottom < -120 || r.top > H + 120 || r.width === 0) continue;
      rects.set([r.left, r.top, r.width, r.height], n * 4);
      kinds[n] = a.kind;
      srcs[n] = a.src;
      const ig = !live ? 1 : a.igniteAt < 0 ? 0 : Math.min(1, (now - a.igniteAt) / 1700);
      ignites[n] = 1 - Math.pow(1 - ig, 3);
      n++;
    }
    mouse.x += (mouse.tx - mouse.x) * 0.12;
    mouse.y += (mouse.ty - mouse.y) * 0.12;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, grid[0], grid[1]);
    gl.useProgram(cellProg.p);
    gl.uniform2f(cellProg.u('uGrid'), grid[0], grid[1]);
    gl.uniform2f(cellProg.u('uCellPx'), cellCss[0], cellCss[1]);
    gl.uniform2f(cellProg.u('uView'), W, H);
    gl.uniform1f(cellProg.u('uTime'), t);
    gl.uniform2f(cellProg.u('uMouse'), mouse.x, mouse.y);
    gl.uniform1i(cellProg.u('uCount'), n);
    gl.uniform4fv(cellProg.u('uRect'), rects);
    gl.uniform1iv(cellProg.u('uKind'), kinds);
    gl.uniform1fv(cellProg.u('uIgnite'), ignites);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, orcaTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, typeTex[0]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, typeTex[1]);
    gl.uniform1i(cellProg.u('uOrca'), 0);
    gl.uniform1i(cellProg.u('uType0'), 1);
    gl.uniform1i(cellProg.u('uType1'), 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(glyphProg.p);
    gl.uniform2f(glyphProg.u('uRes'), canvas.width, canvas.height);
    gl.uniform2f(glyphProg.u('uGrid'), grid[0], grid[1]);
    gl.uniform2f(glyphProg.u('uCellDev'), cellCss[0] * dpr, cellCss[1] * dpr);
    gl.uniform1f(glyphProg.u('uTime'), live ? t : 0);
    gl.uniform1f(glyphProg.u('uDpr'), dpr);
    gl.uniform1i(glyphProg.u('uCount'), n);
    gl.uniform4fv(glyphProg.u('uRect'), rects);
    gl.uniform1iv(glyphProg.u('uSrc'), srcs);
    gl.uniform1iv(glyphProg.u('uKind'), kinds);
    gl.uniform1f(glyphProg.u('uScroll'), Math.floor(window.scrollY / cellCss[1]));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, codeTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, typeTex[0]);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, typeTex[1]);
    gl.uniform1i(glyphProg.u('uCells'), 0);
    gl.uniform1i(glyphProg.u('uAtlas'), 1);
    gl.uniform1i(glyphProg.u('uCode'), 2);
    gl.uniform1i(glyphProg.u('uType0'), 3);
    gl.uniform1i(glyphProg.u('uType1'), 4);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (frameCount++ === 0) document.documentElement.classList.add('art-ready');
  };

  let raf = 0;
  let pending = 0;
  const loop = (now: number) => {
    raf = 0;
    if (document.hidden || !moving()) return;
    render(now);
    raf = requestAnimationFrame(loop);
  };
  const requestFrame = () => {
    if (pending) return;
    pending = requestAnimationFrame((now) => { pending = 0; render(now); });
  };
  const play = () => { if (!raf && moving() && !document.hidden) raf = requestAnimationFrame(loop); else requestFrame(); };

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => { resize(); requestFrame(); }, 120);
  });
  window.addEventListener('scroll', () => { if (!moving()) requestFrame(); }, { passive: true });
  document.addEventListener('visibilitychange', play);
  document.fonts.ready.then(() => { drawTypes(); requestFrame(); });

  play();
  return { play, frames: () => frameCount };
}
