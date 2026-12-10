export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Run `on` while the element is on screen and `off` when it leaves. */
export function whileVisible(el: Element, on: () => void, off: () => void, margin = '0px') {
  let visible = false;
  const io = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting === visible) return;
      visible = entry.isIntersecting;
      visible ? on() : off();
    },
    { rootMargin: margin },
  );
  io.observe(el);
  document.addEventListener('visibilitychange', () => {
    if (!visible) return;
    document.hidden ? off() : on();
  });
}

/** A frame loop that hands the callback elapsed seconds and can be paused. */
export function loop(fn: (dt: number, now: number) => void) {
  let raf = 0;
  let last = 0;
  const tick = (t: number) => {
    const dt = last ? Math.min((t - last) / 1000, 0.05) : 0;
    last = t;
    fn(dt, t / 1000);
    raf = requestAnimationFrame(tick);
  };
  return {
    start() {
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}

/** Defer non-essential work until the page has loaded and settled. */
export function afterLoad(fn: () => void, delay = 400) {
  const go = () => window.setTimeout(fn, delay);
  document.readyState === 'complete' ? go() : window.addEventListener('load', go, { once: true });
}

export const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0');

export function brisbaneTime(d = new Date()) {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}
