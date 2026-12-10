import { afterLoad, loop, reducedMotion, whileVisible } from './util';

type Kind = 'brief' | 'work' | 'rework' | 'review' | 'reject' | 'ship';
interface Ev {
  ch: number;
  t0: number;
  t1: number;
  kind: Kind;
  to?: number;
}

const CH = { brief: 0, review: 4, ship: 5 } as const;
const AGENTS = [1, 2, 3];
const ROWS = 6;

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generates an endless, plausible schedule: briefs go out, agents work, I review, some work is sent back. */
function scheduler(seed = 7) {
  const r = rng(seed);
  const evs: Ev[] = [];
  const free = [0, 0, 0, 0];
  let reviewFree = 0;
  let next = 0.4;
  const between = (a: number, b: number) => a + r() * (b - a);

  function job() {
    const t = next;
    const agent = AGENTS.slice().sort((a, b) => free[a] - free[b] + (r() - 0.5) * 0.6)[0];
    evs.push({ ch: CH.brief, t0: t, t1: t + 0.32, kind: 'brief', to: agent });
    let start = Math.max(t + 0.35, free[agent] + 0.2);
    let end = start + between(2.4, 5.2);
    evs.push({ ch: agent, t0: start, t1: end, kind: 'work' });
    let rv = Math.max(end + 0.15, reviewFree + 0.12);
    let rvEnd = rv + between(0.7, 1.1);
    if (r() < 0.32) {
      evs.push({ ch: CH.review, t0: rv, t1: rvEnd, kind: 'reject', to: agent });
      start = rvEnd + 0.25;
      end = start + between(1.2, 2.4);
      evs.push({ ch: agent, t0: start, t1: end, kind: 'rework' });
      reviewFree = rvEnd;
      rv = Math.max(end + 0.15, reviewFree + 0.12);
      rvEnd = rv + between(0.5, 0.8);
    }
    evs.push({ ch: CH.review, t0: rv, t1: rvEnd, kind: 'review' });
    evs.push({ ch: CH.ship, t0: rvEnd + 0.18, t1: rvEnd + 0.5, kind: 'ship' });
    reviewFree = rvEnd;
    free[agent] = end;
    next = t + between(1.1, 2.3);
  }

  return {
    evs,
    until(t: number) {
      while (next < t) job();
    },
    prune(t: number) {
      let i = 0;
      while (i < evs.length && evs[i].t1 < t) i++;
      if (i > 64) evs.splice(0, i);
    },
  };
}

const STATE: Record<Kind, string> = {
  brief: 'sending brief',
  work: 'working',
  rework: 'fixing',
  review: 'checking',
  reject: 'sent back',
  ship: 'shipped',
};

export function initScope(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-scope-canvas]')!;
  const ctx = canvas.getContext('2d')!;
  const stateEls = [...root.querySelectorAll<HTMLElement>('[data-state]')];
  const tEl = root.querySelector<HTMLElement>('[data-scope-t]')!;
  const css = getComputedStyle(document.documentElement);
  const col = {
    fg: css.getPropertyValue('--fg').trim(),
    fg2: css.getPropertyValue('--fg-2').trim(),
    fg3: css.getPropertyValue('--fg-3').trim(),
    line: css.getPropertyValue('--line').trim(),
    signal: css.getPropertyValue('--signal').trim(),
  };
  const mono = css.getPropertyValue('--mono').trim();

  const sched = scheduler();
  let now = 30;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let pointerX: number | null = null;
  const lastStates: string[] = [];

  const pps = () => (w < 520 ? 30 : 44);
  const playX = () => Math.round(w * (w < 520 ? 0.8 : 0.84));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = rect.width;
    h = rect.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    draw();
  }

  function stateAt(t: number) {
    const out: { label: string; kind: Kind | null }[] = Array.from({ length: ROWS }, () => ({ label: 'idle', kind: null }));
    for (const e of sched.evs) {
      if (t >= e.t0 && t <= e.t1) out[e.ch] = { label: STATE[e.kind], kind: e.kind };
    }
    for (const e of sched.evs) {
      if (e.kind === 'reject' && t > e.t1 && t < e.t1 + 0.5) out[e.ch] = { label: 'sent back', kind: 'reject' };
    }
    return out;
  }

  function updateStates(t: number) {
    const st = stateAt(t);
    st.forEach((s, i) => {
      const key = s.label;
      if (lastStates[i] === key) return;
      lastStates[i] = key;
      const el = stateEls[i];
      el.textContent = key;
      el.classList.toggle('is-on', !!s.kind && s.kind !== 'reject' && s.kind !== 'ship');
      el.classList.toggle('is-hot', s.kind === 'reject' || s.kind === 'ship');
    });
  }

  function draw() {
    if (!w) return;
    const P = pps();
    const px = playX();
    const tLeft = now - px / P;
    const rh = h / ROWS;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // graticule: fixed to the playhead like a scope screen
    ctx.lineWidth = 1;
    for (let s = 0; px - s * P > 0; s++) {
      const x = Math.round(px - s * P) + 0.5;
      ctx.strokeStyle = s % 5 === 0 ? col.line : 'rgba(235,232,224,0.035)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      if (s % 5 === 0 && s > 0) {
        ctx.fillStyle = col.fg3;
        ctx.font = `10px ${mono}`;
        ctx.fillText(`-${s}s`, x + 4, h - 6);
      }
    }
    for (let i = 1; i < ROWS; i++) {
      const y = Math.round(i * rh) + 0.5;
      ctx.strokeStyle = col.line;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const xOf = (t: number) => px - (now - t) * P;

    // traces
    for (let ch = 0; ch < ROWS; ch++) {
      const top = ch * rh;
      const lo = Math.round(top + rh * 0.72) + 0.5;
      const hi = Math.round(top + rh * 0.3) + 0.5;
      const segs = sched.evs.filter((e) => e.ch === ch && e.t1 > tLeft && e.t0 < now);
      const me = ch === CH.brief || ch === CH.review;

      for (const e of segs) {
        const x0 = Math.max(0, xOf(e.t0));
        const x1 = Math.min(px, xOf(e.t1));
        if (e.kind === 'ship') {
          ctx.fillStyle = col.signal;
          ctx.fillRect(Math.round(x0), Math.round(top + rh / 2 - 3), 6, 6);
          continue;
        }
        ctx.fillStyle = e.kind === 'reject' ? 'rgba(255,91,31,0.16)' : e.kind === 'rework' ? 'rgba(235,232,224,0.04)' : 'rgba(235,232,224,0.07)';
        ctx.fillRect(x0, hi, x1 - x0, lo - hi);
        if (e.kind === 'rework') {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, hi, x1 - x0, lo - hi);
          ctx.clip();
          ctx.strokeStyle = 'rgba(235,232,224,0.12)';
          for (let x = Math.floor(x0 / 5) * 5 - (lo - hi); x < x1; x += 5) {
            ctx.beginPath();
            ctx.moveTo(x, lo);
            ctx.lineTo(x + (lo - hi), hi);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      ctx.beginPath();
      ctx.moveTo(0, lo);
      for (const e of segs) {
        if (e.kind === 'ship') continue;
        const x0 = Math.max(0, xOf(e.t0));
        const x1 = Math.min(px, xOf(e.t1));
        ctx.lineTo(x0, lo);
        ctx.lineTo(x0, hi);
        ctx.lineTo(x1, hi);
        ctx.lineTo(x1, e.t1 < now ? lo : hi);
      }
      const last = segs.filter((e) => e.kind !== 'ship').at(-1);
      ctx.lineTo(px, last && last.t1 >= now ? hi : lo);
      ctx.strokeStyle = me ? col.fg : col.fg2;
      ctx.stroke();

      for (const e of segs) {
        if (e.kind !== 'reject') continue;
        const x0 = Math.max(0, xOf(e.t0));
        const x1 = Math.min(px, xOf(e.t1));
        ctx.strokeStyle = col.signal;
        ctx.beginPath();
        ctx.moveTo(x0, lo);
        ctx.lineTo(x0, hi);
        ctx.lineTo(x1, hi);
        if (e.t1 < now) ctx.lineTo(x1, lo);
        ctx.stroke();
      }
    }

    // links: brief -> agent, rejected review -> agent
    ctx.save();
    ctx.setLineDash([2, 3]);
    for (const e of sched.evs) {
      if (e.to === undefined || e.t1 < tLeft || e.t1 > now) continue;
      const x = Math.round(xOf(e.t1)) + 0.5;
      const fromY = e.ch * rh + rh * 0.5;
      const toY = e.to * rh + rh * 0.3;
      ctx.strokeStyle = e.kind === 'reject' ? col.signal : 'rgba(235,232,224,0.22)';
      ctx.beginPath();
      ctx.moveTo(x, e.kind === 'reject' ? e.ch * rh + rh * 0.3 : fromY);
      ctx.lineTo(x, e.kind === 'reject' ? e.to * rh + rh * 0.72 : toY);
      ctx.stroke();
    }
    ctx.restore();

    // future region
    ctx.fillStyle = 'rgba(10,11,10,0.55)';
    ctx.fillRect(px + 1, 0, w - px, h);
    ctx.save();
    ctx.setLineDash([1, 4]);
    ctx.strokeStyle = col.line;
    for (let ch = 0; ch < ROWS; ch++) {
      const y = Math.round(ch * rh + rh * 0.72) + 0.5;
      ctx.beginPath();
      ctx.moveTo(px, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();

    // playhead
    ctx.strokeStyle = col.signal;
    ctx.beginPath();
    ctx.moveTo(px + 0.5, 0);
    ctx.lineTo(px + 0.5, h);
    ctx.stroke();
    ctx.fillStyle = col.signal;
    ctx.font = `10px ${mono}`;
    ctx.fillText('now', px + 5, 12);

    // cursor
    if (pointerX !== null && pointerX < px) {
      const x = Math.round(pointerX) + 0.5;
      ctx.strokeStyle = col.fg;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      const dt = (px - pointerX) / P;
      const label = `-${dt.toFixed(1)}s`;
      ctx.font = `10px ${mono}`;
      const tw = ctx.measureText(label).width;
      const lx = x + 6 + tw > px ? x - tw - 10 : x + 4;
      ctx.fillStyle = '#0f110f';
      ctx.fillRect(lx - 2, 2, tw + 6, 14);
      ctx.fillStyle = col.fg;
      ctx.fillText(label, lx + 1, 12);
    }
  }

  function frame(dt: number) {
    now += dt;
    sched.until(now + 10);
    sched.prune(now - 40);
    draw();
    const P = pps();
    const px = playX();
    const t = pointerX !== null && pointerX < px ? now - (px - pointerX) / P : now;
    updateStates(t);
  }

  sched.until(now + 10);
  updateStates(now);
  const l = loop(frame);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    pointerX = e.clientX - rect.left;
    const px = playX();
    tEl.textContent = pointerX < px ? `t = -${((px - pointerX) / pps()).toFixed(1)}s` : 't = now';
    if (reducedMotion.matches) frame(0);
  });
  canvas.addEventListener('pointerleave', () => {
    pointerX = null;
    tEl.textContent = 't = now';
    if (reducedMotion.matches) frame(0);
  });

  document.fonts?.ready.then(() => draw());

  const run = () => (reducedMotion.matches ? frame(0) : l.start());
  afterLoad(() => whileVisible(root, run, () => l.stop()), 900);
  reducedMotion.addEventListener('change', () => (reducedMotion.matches ? l.stop() : l.start()));
}
