// 2D canvas masks the shader samples: the orca silhouette and headline letterforms.

export const ORCA_W = 1000;
export const ORCA_H = 420;

// Side view, head left: blunt rounded melon, tall dorsal fin, broad paddle flipper, spread flukes.
const BODY =
  'M40 250 C30 215 45 180 90 165 C150 145 230 135 330 128 C380 125 405 124 420 122 ' +
  'C432 90 448 40 462 8 C466 2 474 4 474 12 C476 50 486 92 520 124 ' +
  'C600 132 700 150 800 182 C840 196 870 204 895 208 C925 196 955 168 990 150 ' +
  'C992 175 975 205 948 216 C975 230 992 258 990 284 C955 262 925 236 895 228 ' +
  'C840 236 780 260 700 290 C600 325 480 345 380 345 C280 345 190 330 130 305 ' +
  'C90 290 60 272 40 250 Z';
const FLIPPER = 'M225 315 C230 350 255 395 300 412 C330 422 352 410 345 385 C338 355 318 330 300 318 Z';
// the white markings: eye patch, chin, belly and the flank lobe that sweeps up toward the tail
const EYE = 'M138 197 C158 168 234 158 296 175 C280 203 216 218 166 214 C147 212 133 205 138 197 Z';
const BELLY = 'M30 238 C70 258 140 284 230 302 C320 316 430 318 520 304 C580 292 630 262 712 228 C700 262 670 296 630 330 C560 380 400 390 260 380 C140 370 60 330 20 262 Z';

function layer(draw: (ctx: CanvasRenderingContext2D) => void, filter = 'none') {
  const c = document.createElement('canvas');
  c.width = ORCA_W;
  c.height = ORCA_H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ORCA_W, ORCA_H);
  ctx.filter = filter;
  draw(ctx);
  return ctx.getImageData(0, 0, ORCA_W, ORCA_H).data;
}

export function orcaMask(): ImageData {
  const body = new Path2D(BODY);
  body.addPath(new Path2D(FLIPPER));
  const fillBody = (ctx: CanvasRenderingContext2D) => { ctx.fillStyle = '#fff'; ctx.fill(body); };
  const r = layer(fillBody);
  const g = layer((ctx) => {
    ctx.save();
    ctx.clip(new Path2D(BODY));
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(EYE));
    ctx.fill(new Path2D(BELLY));
    // grey saddle behind the dorsal fin
    ctx.fillStyle = 'rgb(115,115,115)';
    ctx.beginPath();
    ctx.ellipse(592, 138, 78, 14, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }, 'blur(2px)');
  const b = layer(fillBody, 'blur(26px)');
  const out = new ImageData(ORCA_W, ORCA_H);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = r[i];
    out.data[i + 1] = g[i];
    out.data[i + 2] = Math.min(255, b[i] * 1.3);
    out.data[i + 3] = 255;
  }
  return out;
}

// Pack every glyph headline's mask into one texture; returns the uv box of each.
export function typeAtlas(els: HTMLElement[]): { canvas: HTMLCanvasElement; uvs: number[][] } {
  const masks = els.map((el) => typeMask(el));
  const gap = 6;
  const width = Math.max(1, ...masks.map((m) => m.width));
  const total = masks.reduce((h, m) => h + m.height + gap, 0);
  const scale = Math.min(1, 4096 / total, 4096 / width);
  const c = document.createElement('canvas');
  c.width = Math.ceil(width * scale);
  c.height = Math.max(1, Math.ceil(total * scale));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  let y = 0;
  const uvs = masks.map((m) => {
    const w = m.width * scale, h = m.height * scale;
    ctx.drawImage(m, 0, y, w, h);
    const uv = [0, y / c.height, w / c.width, (y + h) / c.height];
    y += h + gap * scale;
    return uv;
  });
  return { canvas: c, uvs };
}

// Draw an element's text exactly where the browser laid it out, as a white-on-black mask.
export function typeMask(el: HTMLElement): HTMLCanvasElement {
  const box = el.getBoundingClientRect();
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(box.width));
  c.height = Math.max(1, Math.round(box.height));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  const cs = getComputedStyle(el);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  const spacing = parseFloat(cs.letterSpacing) || 0;
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${spacing}px`;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    const re = /\S+/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      const metrics = ctx.measureText(m[0]);
      const ascent = metrics.fontBoundingBoxAscent ?? r.height * 0.8;
      const descent = metrics.fontBoundingBoxDescent ?? r.height * 0.2;
      const y = r.top - box.top + (r.height - (ascent + descent)) / 2 + ascent;
      ctx.fillText(m[0], r.left - box.left, y);
    }
  }
  return c;
}

// Printable ASCII in a 16 x 6 grid; slot 0 (space) becomes a faint dot so the art has no holes.
export function glyphAtlas(family: string): HTMLCanvasElement {
  const cw = 40, chh = 64;
  const c = document.createElement('canvas');
  c.width = cw * 16;
  c.height = chh * 6;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff';
  ctx.font = `500 50px ${family}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 95; i++) {
    const x = (i % 16) * cw + cw / 2;
    const y = Math.floor(i / 16) * chh + chh / 2 + 2;
    if (i === 0) {
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else ctx.fillText(String.fromCharCode(32 + i), x, y);
  }
  return c;
}
