import { brisbaneTime, reducedMotion } from './util';

const root = document.documentElement;

// the glyph field: WebGL2 when available, the pre-rendered still when not
const canvas = document.querySelector<HTMLCanvasElement>('[data-field]');
if (canvas) {
  const fail = (err: unknown) => {
    console.warn('glyph field off:', err);
    root.classList.add('no-gl');
  };
  const boot = () => {
    // if the field has not drawn within a few seconds, show the still instead of an empty screen
    const watchdog = setTimeout(() => !root.classList.contains('gl-on') && fail('timed out'), 9000);
    import('./render/renderer')
      .then((m) => m.startRenderer(canvas, { reduced: reducedMotion.matches }))
      .catch(fail)
      .finally(() => clearTimeout(watchdog));
  };
  const idle = (fn: () => void) =>
    'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1200 }) : setTimeout(fn, 200);
  if (!('WebGL2RenderingContext' in window)) root.classList.add('no-gl');
  else if (document.readyState === 'complete') idle(boot);
  else window.addEventListener('load', () => idle(boot), { once: true });
}

// Brisbane clock
const clocks = document.querySelectorAll<HTMLElement>('[data-clock]');
const tickClock = () => clocks.forEach((c) => (c.textContent = brisbaneTime()));
tickClock();
setInterval(tickClock, 1000);

// current section in the bar
const sections = [...document.querySelectorAll<HTMLElement>('main > section[id]')];
const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('[data-nav]')];
let ticking = false;
function onScroll() {
  ticking = false;
  const mid = window.scrollY + window.innerHeight * 0.4;
  let current = sections[0];
  for (const s of sections) if (s.offsetTop <= mid) current = s;
  navLinks.forEach((a) => {
    const on = a.dataset.nav === current?.id;
    a.classList.toggle('is-active', on);
    on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
  });
}
window.addEventListener(
  'scroll',
  () => {
    if (!ticking) requestAnimationFrame(onScroll);
    ticking = true;
  },
  { passive: true },
);
onScroll();

// number keys jump between sections
const keyTargets: Record<string, string> = { '0': 'top', '1': 'work', '2': 'lab', '3': 'more', '4': 'contact' };
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, [contenteditable], dialog')) return;
  const id = keyTargets[e.key];
  const el = id && document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  el.scrollIntoView();
  const h = el.querySelector<HTMLElement>('h1, h2');
  if (h) {
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }
});

// copy email
document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
  const label = btn.querySelector<HTMLElement>('[data-copy-label]')!;
  const original = label.textContent;
  let t = 0;
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy!);
      label.textContent = 'Copied';
    } catch {
      label.textContent = 'Press Ctrl+C to copy';
      const r = document.createRange();
      r.selectNodeContents(document.querySelector('[data-email]')!);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    clearTimeout(t);
    t = window.setTimeout(() => (label.textContent = original), 1600);
  });
});

// lab countdown
document.querySelectorAll<HTMLElement>('[data-countdown]').forEach((el) => {
  const end = new Date(el.dataset.countdown!).getTime();
  const out = el.querySelector<HTMLElement>('[data-count]')!;
  const pad = (n: number) => String(n).padStart(2, '0');
  const tick = () => {
    const s = Math.max(0, Math.floor((end - Date.now()) / 1000));
    out.textContent = s ? `${Math.floor(s / 86400)}d ${pad(Math.floor(s / 3600) % 24)}h ${pad(Math.floor(s / 60) % 60)}m ${pad(s % 60)}s` : 'Deadline passed. Results soon.';
  };
  tick();
  setInterval(tick, 1000);
});
