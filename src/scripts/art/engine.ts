// The art controller: reads the page (art boxes, scroll, pointer, section hues), builds the glyph and
// headline atlases, and hands each frame to the renderer. The renderer lives in a worker when the
// browser supports OffscreenCanvas, so WebGL setup never blocks the main thread.
import { typeAtlas, glyphAtlas } from './masks';
import { createRenderer, SOURCES, MAX, type Frame, type Size } from './renderer';

const KINDS: Record<string, number> = { orca: 0, type: 1, council: 3, pod: 4, gate: 5, wave: 6, river: 7 };
const STILL_TIME = 14.0;

type RGB = [number, number, number];
const C: Record<string, RGB> = {
  amber: [1, 0.7, 0.36], pink: [1, 0.43, 0.69], violet: [0.6, 0.48, 1], cyan: [0.36, 0.86, 1],
  blue: [0.45, 0.6, 1], white: [1, 0.97, 0.93],
};
// Each section has one dominant hue taken from its object: [field, letters from, letters to]
const HUES: Record<string, [RGB, RGB, RGB]> = {
  hero: [C.violet, C.white, C.amber],
  council: [C.pink, C.amber, C.pink],
  skills: [C.cyan, C.cyan, C.white],
  jobhire: [C.amber, C.amber, C.white],
  cadence: [C.violet, C.violet, C.pink],
  sentinel: [C.blue, C.cyan, C.amber],
  lab: [C.amber, C.amber, C.pink],
  quiet: [C.violet, C.violet, C.cyan],
  contact: [C.pink, C.pink, C.amber],
};

// Sentinel transit lines (box space, x scaled by the box aspect in the shader); keep in step with lineP() in shaders.ts
const LINES = [
  [[0.03, 0.22], [0.34, 0.22], [0.52, 0.42], [0.97, 0.42]],
  [[0.1, 0.92], [0.28, 0.92], [0.44, 0.74], [0.44, 0.06]],
  [[0.2, 0.04], [0.2, 0.3], [0.38, 0.5], [0.97, 0.5]],
  [[0.62, 0.96], [0.62, 0.72], [0.76, 0.58], [0.76, 0.05]],
  [[0.03, 0.66], [0.3, 0.66], [0.5, 0.86], [0.97, 0.86]],
];
function vehicles(out: Float32Array, t: number, aspect: number) {
  LINES.forEach((pts, l) => {
    const seg = pts.slice(1).map((b, k) => Math.hypot((b[0] - pts[k][0]) * aspect, b[1] - pts[k][1]));
    const total = seg.reduce((a, b) => a + b, 0);
    for (let j = 0; j < 3; j++) {
      let u = ((((t * (0.025 + 0.006 * l) + j / 3 + l * 0.21) % 1) + 1) % 1) * total;
      let k = 0;
      while (k < 2 && u > seg[k]) { u -= seg[k]; k++; }
      const f = Math.min(1, u / seg[k]);
      const a = pts[k], b = pts[k + 1];
      out.set([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, l % 2, 0], (l * 3 + j) * 4);
    }
  });
}

interface Anchor {
  el: HTMLElement;
  kind: number;
  src: number;
  typeSlot: number;
  igniteAt: number;
  hue: [RGB, RGB, RGB];
  fill: number;
}

export interface ArtOptions {
  canvas: HTMLCanvasElement;
  moving: () => boolean;
}

interface Backend {
  resize(s: Size): void;
  setType(c: HTMLCanvasElement): void;
  render(f: Frame): void;
}

const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 400));

function sizeNow(): Size {
  const mobile = window.innerWidth < 720;
  return { W: window.innerWidth, H: window.innerHeight, dpr: Math.min(window.devicePixelRatio || 1, 1.5), cell: mobile ? [7, 11.5] : [8.5, 14] };
}

async function workerBackend(canvas: HTMLCanvasElement, glyphs: HTMLCanvasElement, onDrawn: () => void): Promise<Backend> {
  const offscreen = canvas.transferControlToOffscreen();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const bitmap = await createImageBitmap(glyphs);
  await new Promise<void>((resolve, reject) => {
    worker.onmessage = (e) => {
      if (e.data.type === 'ready') resolve();
      else if (e.data.type === 'error') reject(new Error(e.data.message));
      else if (e.data.type === 'drawn') onDrawn();
    };
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage({ type: 'init', canvas: offscreen, glyphs: bitmap, origin: location.origin, size: sizeNow() }, [offscreen, bitmap]);
  });
  return {
    resize: (size) => worker.postMessage({ type: 'resize', size }),
    setType: (c) => { createImageBitmap(c).then((img) => worker.postMessage({ type: 'typeAtlas', img }, [img])); },
    render: (frame) => worker.postMessage({ type: 'frame', frame }),
  };
}

async function directBackend(canvas: HTMLCanvasElement, glyphs: HTMLCanvasElement, onDrawn: () => void): Promise<Backend> {
  const r = await createRenderer(canvas, glyphs, location.origin);
  let drawn = false;
  return {
    resize: (s) => r.resize(s),
    setType: (c) => r.setType(c),
    render: (f) => { r.render(f); if (!drawn) { drawn = true; onDrawn(); } },
  };
}

export async function startArt({ canvas, moving }: ArtOptions) {
  await document.fonts.load('500 50px "Code"');
  const glyphs = glyphAtlas('"Code", monospace');
  const onDrawn = () => document.documentElement.classList.add('art-ready');
  const backend = 'transferControlToOffscreen' in canvas
    ? await workerBackend(canvas, glyphs, onDrawn)
    : await directBackend(canvas, glyphs, onDrawn);

  const anchors: Anchor[] = [];
  let typeCount = 0;
  document.querySelectorAll<HTMLElement>('[data-art]').forEach((el) => {
    const kindName = el.dataset.art!;
    const typeSlot = kindName === 'type' ? typeCount++ : -1;
    const hue = HUES[el.dataset.hue ?? el.dataset.src ?? 'hero'] ?? HUES.hero;
    anchors.push({ el, kind: KINDS[kindName], typeSlot, hue, fill: 0, src: Math.max(0, SOURCES.indexOf((el.dataset.src ?? 'hero') as (typeof SOURCES)[number])), igniteAt: -1 });
  });
  const typeAnchors = anchors.filter((a) => a.typeSlot >= 0);
  let typeUVs: number[][] = [];

  // near is the headlines within reach of the screen; the rest are packed in when the browser is idle
  const drawTypes = (all = true) => {
    const reach = window.innerHeight * 1.6;
    const list = all ? typeAnchors : typeAnchors.filter((a) => { const r = a.el.getBoundingClientRect(); return r.bottom > -reach && r.top < reach; });
    const atlas = typeAtlas(list.map((a) => a.el));
    typeUVs = typeAnchors.map((a) => atlas.uvs[list.indexOf(a)] ?? [0, 0, 0, 0]);
    backend.setType(atlas.canvas);
    // small headings get more solid fill so they stay readable; big ones show more of the code
    for (const a of list) {
      const px = parseFloat(getComputedStyle(a.el).fontSize) || 80;
      a.fill = 0.5 - 0.36 * Math.min(1, Math.max(0, (px - 40) / 120));
    }
  };

  const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-hue-section]'));
  const field = new Float32Array(C.violet);

  let size = sizeNow();
  const resize = () => {
    size = sizeNow();
    backend.resize(size);
    drawTypes(false);
    idle(() => drawTypes(true));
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

  const start = performance.now();
  let frameCount = 0;

  const render = (now: number) => {
    const live = moving();
    const t = live ? (now - start) / 1000 + STILL_TIME * 0.3 : STILL_TIME;
    const f: Frame = {
      t, live, n: 0,
      rects: new Float32Array(MAX * 4), kinds: new Int32Array(MAX), srcs: new Int32Array(MAX), ignites: new Float32Array(MAX),
      uvs: new Float32Array(MAX * 4), tintA: new Float32Array(MAX * 3), tintB: new Float32Array(MAX * 3), fills: new Float32Array(MAX),
      veh: new Float32Array(15 * 4), field, mouse: [0, 0], scroll: Math.floor(window.scrollY / size.cell[1]),
    };
    for (const a of anchors) {
      if (f.n >= MAX) break;
      const r = a.el.getBoundingClientRect();
      if (r.bottom < -120 || r.top > size.H + 120 || r.width === 0) continue;
      const n = f.n;
      f.rects.set([r.left, r.top, r.width, r.height], n * 4);
      f.kinds[n] = a.kind;
      f.srcs[n] = a.src;
      const ig = !live ? 1 : a.igniteAt < 0 ? 0 : Math.min(1, (now - a.igniteAt) / 1700);
      f.ignites[n] = 1 - Math.pow(1 - ig, 3);
      f.uvs.set(a.typeSlot >= 0 ? typeUVs[a.typeSlot] ?? [0, 0, 0, 0] : [0, 0, 0, 0], n * 4);
      f.tintA.set(a.hue[1], n * 3);
      f.tintB.set(a.hue[2], n * 3);
      f.fills[n] = a.fill;
      if (a.kind === 7) vehicles(f.veh, t, r.width / r.height);
      f.n++;
    }
    // the field takes the hue of the section in the middle of the screen
    const mid = size.H * 0.5;
    const sec = sections.find((el) => { const r = el.getBoundingClientRect(); return r.top <= mid && r.bottom > mid; });
    const target = (sec && HUES[sec.dataset.hueSection!]?.[0]) || C.violet;
    for (let k = 0; k < 3; k++) field[k] += (target[k] - field[k]) * (live ? 0.04 : 1);
    mouse.x += (mouse.tx - mouse.x) * 0.12;
    mouse.y += (mouse.ty - mouse.y) * 0.12;
    f.mouse = [mouse.x, mouse.y];
    f.field = new Float32Array(field);
    backend.render(f);
    frameCount++;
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
  document.fonts.ready.then(() => idle(() => { drawTypes(true); requestFrame(); }));

  play();
  return { play, frames: () => frameCount };
}
