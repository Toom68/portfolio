// 2D canvas masks the shader samples: the orca silhouette and headline letterforms.

export const ORCA_W = 1000;
export const ORCA_H = 400;

const BODY =
  'M30 212 C30 180 70 160 120 150 C200 132 300 112 410 106 C425 80 440 40 452 10 C456 4 462 6 462 14 ' +
  'C470 50 488 86 530 108 C620 118 720 140 820 178 C850 190 870 196 900 200 C930 190 960 160 995 140 ' +
  'C990 175 975 200 950 212 C975 228 990 255 992 285 C958 262 928 232 898 226 C850 232 800 250 740 272 ' +
  'C640 305 520 326 400 330 C300 333 200 315 130 285 C90 268 55 248 38 232 C32 226 30 220 30 212 Z';
const PEC = 'M250 300 C270 330 300 372 340 388 C360 395 372 385 365 368 C350 335 330 312 320 296 Z';
const EYE = 'M150 168 C172 156 218 156 250 170 C232 182 192 186 162 181 C150 179 145 174 150 168 Z';
const BELLY =
  'M40 226 C80 250 150 282 240 300 C330 316 420 314 470 300 C540 280 600 262 668 248 ' +
  'C626 270 566 294 506 314 C420 336 300 336 210 316 C140 300 80 270 40 234 Z';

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
  body.addPath(new Path2D(PEC));
  const fillBody = (ctx: CanvasRenderingContext2D) => { ctx.fillStyle = '#fff'; ctx.fill(body); };
  const r = layer(fillBody);
  const g = layer((ctx) => {
    ctx.save();
    ctx.clip(new Path2D(BODY));
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(EYE));
    ctx.fill(new Path2D(BELLY));
    ctx.fillStyle = 'rgb(110,110,110)';
    ctx.beginPath();
    ctx.ellipse(585, 124, 62, 13, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }, 'blur(1.5px)');
  const b = layer(fillBody, 'blur(22px)');
  const out = new ImageData(ORCA_W, ORCA_H);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = r[i];
    out.data[i + 1] = g[i];
    out.data[i + 2] = Math.min(255, b[i] * 1.25);
    out.data[i + 3] = 255;
  }
  return out;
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
