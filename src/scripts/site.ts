import { brisbaneTime } from './util';

// reveal on scroll
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    }
  },
  { rootMargin: '0px 0px -8% 0px' },
);
document.querySelectorAll('.rv, .rv-rule').forEach((el) => io.observe(el));

// Brisbane clock
const clocks = document.querySelectorAll<HTMLElement>('[data-clock]');
const tickClock = () => clocks.forEach((c) => (c.textContent = brisbaneTime()));
tickClock();
setInterval(tickClock, 1000);

// status bar: scrolled state, progress, current section
const bar = document.querySelector<HTMLElement>('[data-bar]');
const progress = document.querySelector<HTMLElement>('[data-progress]');
const readout = document.querySelector<HTMLElement>('[data-section-readout]');
const sections = [...document.querySelectorAll<HTMLElement>('[data-section]')];
const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('[data-nav]')];
let ticking = false;

function onScroll() {
  ticking = false;
  const y = window.scrollY;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  bar?.classList.toggle('is-scrolled', y > 8);
  progress?.style.setProperty('--p', String(max > 0 ? Math.min(1, y / max) : 0));

  const mid = y + window.innerHeight * 0.35;
  let current = sections[0];
  for (const s of sections) if (s.offsetTop <= mid) current = s;
  if (y >= max - 4) current = sections[sections.length - 1];
  if (current && readout && readout.textContent !== current.dataset.section) {
    readout.textContent = current.dataset.section ?? '';
    navLinks.forEach((a) => a.classList.toggle('is-active', a.dataset.nav === current.id));
  }
  document.dispatchEvent(new CustomEvent('site:scroll', { detail: { y, max } }));
}

window.addEventListener(
  'scroll',
  () => {
    if (!ticking) requestAnimationFrame(onScroll);
    ticking = true;
  },
  { passive: true },
);
window.addEventListener('resize', onScroll);
onScroll();

// number keys jump between sections
const keyTargets: Record<string, string> = { '0': 'top', '1': 'work', '2': 'lab', '3': 'more', '4': 'contact' };
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, [contenteditable]')) return;
  const id = keyTargets[e.key];
  const el = id && document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  el.scrollIntoView();
  const focusTarget = el.querySelector<HTMLElement>('h1, h2');
  if (focusTarget) {
    focusTarget.setAttribute('tabindex', '-1');
    focusTarget.focus({ preventScroll: true });
  }
});
