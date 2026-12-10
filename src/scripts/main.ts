import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { daysUntil } from './days';

gsap.registerPlugin(ScrollTrigger, SplitText);

declare global {
  interface Window { __motionReady?: boolean }
}

const root = document.documentElement;
const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T>(s);
const $$ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => Array.from(el.querySelectorAll<T>(s));
const EASE = 'expo.out';

window.__motionReady = true;

/* ---------------------------------------------------------------- always-on */

function clock() {
  const el = $('[data-clock]');
  if (!el) return;
  const fmt = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', hour: '2-digit', minute: '2-digit', hour12: false });
  const tick = () => { el.textContent = fmt.format(new Date()); };
  tick();
  setInterval(tick, 15000);
}

function daysLeft() {
  const el = $<HTMLElement>('[data-days]');
  if (!el?.dataset.deadline) return;
  el.textContent = String(daysUntil(el.dataset.deadline));
}

function copyEmail() {
  $$<HTMLButtonElement>('[data-copy]').forEach((btn) => {
    const label = $('[data-copy-label]', btn);
    if (!label) return;
    let timer = 0;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy ?? '');
        label.textContent = 'Copied';
      } catch {
        label.textContent = 'Press Ctrl+C';
        getSelection()?.selectAllChildren(btn.closest('.mail')?.querySelector('.big') ?? btn);
      }
      clearTimeout(timer);
      timer = window.setTimeout(() => { label.textContent = 'Copy'; }, 1600);
    });
  });
}

function gridOverlay() {
  const overlay = $('[data-grid-overlay]');
  if (!overlay) return;
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'g' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    overlay.classList.toggle('on');
  });
}

function header() {
  const head = $<HTMLElement>('[data-header]');
  const n = $('[data-rh-n]');
  const t = $('[data-rh-t]');
  const bar = $<HTMLElement>('[data-progress]');
  if (!head || !n || !t || !bar) return;

  const navLinks = $$<HTMLAnchorElement>('.nav-link');
  let current = '';
  const setRunning = (section: HTMLElement) => {
    const title = section.dataset.rh ?? '';
    if (title === current) return;
    current = title;
    const num = section.dataset.rhN ?? '';
    if (root.classList.contains('motion')) {
      gsap.timeline()
        .to([n, t], { yPercent: -100, opacity: 0, duration: 0.18, ease: 'power2.in' })
        .add(() => { n.textContent = num; t.textContent = title; })
        .fromTo([n, t], { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.4, ease: EASE, stagger: 0.04 });
    } else {
      n.textContent = num;
      t.textContent = title;
    }
    const id = section.id;
    const navTarget = id === 'top' ? '' : ['lab', 'about', 'contact'].includes(id) ? id : id === 'other' ? 'about' : 'work';
    navLinks.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === `#${navTarget}`)));
  };

  const sections = $$<HTMLElement>('[data-section]');
  const probe = () => {
    const y = (head.offsetHeight || 52) + 1;
    const line = window.innerHeight * 0.35;
    let active: HTMLElement | undefined;
    let theme = 'paper';
    for (const s of sections) {
      const r = s.getBoundingClientRect();
      if (r.top <= line && r.bottom > line) active = s;
      if (s.dataset.theme === 'ink' && r.top <= y && r.bottom > y) theme = 'ink';
    }
    if (active) setRunning(active);
    head.dataset.theme = theme;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.setProperty('--p', String(max > 0 ? Math.min(1, window.scrollY / max) : 0));
  };

  let raf = 0;
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; probe(); });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  probe();
}

/* ---------------------------------------------------------------- motion */

let lenis: Lenis | null = null;
let ctx: gsap.Context | null = null;
const observers: IntersectionObserver[] = [];

function onTick(time: number) { lenis?.raf(time * 1000); }

function startLenis() {
  lenis = new Lenis({ duration: 1.1, easing: (t) => 1 - Math.pow(1 - t, 4), wheelMultiplier: 1 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(onTick);
  gsap.ticker.lagSmoothing(0);
}

function stopLenis() {
  gsap.ticker.remove(onTick);
  lenis?.destroy();
  lenis = null;
}

function anchors() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href')!.slice(1);
    const target = id ? document.getElementById(id) : document.body;
    if (!target) return;
    e.preventDefault();
    const focus = () => {
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    };
    const offset = id === 'top' || !id ? 0 : -((document.querySelector<HTMLElement>('[data-header]')?.offsetHeight ?? 52) + 16);
    if (lenis) {
      lenis.scrollTo(id === 'top' ? 0 : target, { offset, onComplete: focus });
    } else {
      const y = id === 'top' ? 0 : target.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: y, behavior: 'auto' });
      focus();
    }
    history.replaceState(null, '', `#${id}`);
  });
}

function whenVisible(el: Element, on: () => void, off: () => void, margin = '0px') {
  const io = new IntersectionObserver(([entry]) => (entry.isIntersecting ? on() : off()), { rootMargin: margin });
  io.observe(el);
  observers.push(io);
}

function intro() {
  const lines = $$('[data-mast-line]');
  const tl = gsap.timeline({ defaults: { ease: EASE } });
  tl.fromTo(lines, { y: 0, yPercent: 105 }, { yPercent: 0, duration: 1.3, stagger: 0.09 }, 0.05);
  tl.to($$('.hero [data-reveal-rule]'), { scaleX: 1, duration: 1.4, stagger: 0.12 }, 0);
  tl.to($$('.hero .meta [data-reveal]'), { opacity: 1, y: 0, duration: 0.8, stagger: 0.05 }, 0.2);
  tl.to($$('.hero .proof [data-reveal]'), { opacity: 1, y: 0, duration: 0.8, stagger: 0.06 }, 0.4);
  tl.to($$('.hero .foot [data-reveal]'), { opacity: 1, y: 0, duration: 0.8, stagger: 0.04 }, 0.6);
}

function splits() {
  $$('[data-split], [data-split-title]').forEach((el) => {
    const isTitle = el.hasAttribute('data-split-title');
    const inHero = !!el.closest('.hero');
    SplitText.create(el, {
      type: 'lines',
      mask: 'lines',
      linesClass: 'split-line',
      aria: 'none',
      autoSplit: true,
      onSplit(self) {
        el.classList.add('is-split');
        return gsap.from(self.lines, {
          yPercent: 108,
          duration: isTitle ? 1.25 : 1.05,
          ease: EASE,
          stagger: isTitle ? 0.1 : 0.07,
          delay: inHero ? 0.5 : 0,
          scrollTrigger: inHero ? undefined : { trigger: el, start: 'top 88%', once: true },
        });
      },
    });
  });
}

function reveals() {
  const items = $$('[data-reveal]').filter((el) => !el.closest('.hero'));
  ScrollTrigger.batch(items, {
    start: 'top 92%',
    once: true,
    onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.9, ease: EASE, stagger: 0.06, overwrite: true }),
  });
  $$('[data-reveal-rule]').filter((el) => !el.closest('.hero')).forEach((el) => {
    gsap.to(el, { scaleX: 1, duration: 1.4, ease: EASE, scrollTrigger: { trigger: el, start: 'top 94%', once: true } });
  });
}

function counters() {
  $$<HTMLElement>('[data-count]').forEach((el) => {
    const end = Number(el.dataset.count);
    const comma = el.dataset.format === 'comma';
    const obj = { v: 0 };
    const render = () => { const v = Math.round(obj.v); el.textContent = comma ? v.toLocaleString('en-AU') : String(v); };
    render();
    gsap.to(obj, {
      v: end,
      duration: end > 100 ? 1.8 : 1.1,
      ease: 'power3.out',
      onUpdate: render,
      scrollTrigger: { trigger: el, start: 'top 85%', once: true },
    });
  });
}

function councilFig() {
  const fig = $('[data-fig="council"]');
  if (!fig) return;
  $$('.cell', fig).forEach((cell, i) => {
    gsap.from($$('.dots i', cell), {
      scale: 0, opacity: 0, duration: 0.5, ease: 'back.out(2)', stagger: { each: 0.025 }, delay: i * 0.12,
      scrollTrigger: { trigger: fig, start: 'top 80%', once: true },
    });
  });
  $$('[data-step]', fig).forEach((step) => {
    ScrollTrigger.create({
      trigger: step, start: 'top 72%',
      onEnter: () => step.classList.add('is-on'),
      onLeaveBack: () => step.classList.remove('is-on'),
    });
  });
}

function ramFig() {
  const fig = $('[data-fig="ram"]');
  if (!fig) return;
  const up = $<HTMLElement>('[data-track="up"]', fig)!;
  const down = $<HTMLElement>('[data-track="down"]', fig)!;
  const stay = $$<HTMLElement>('[data-agent]:not([data-moved])', fig);
  const moved = $$<HTMLElement>('[data-moved]', fig);
  const AGENT = 2.8, UP = 16;

  const dx = (el: HTMLElement) => {
    const idx = Number(el.dataset.from) + Number(el.dataset.slot);
    return up.offsetLeft + (idx * AGENT / UP) * up.clientWidth - (down.offsetLeft + el.offsetLeft);
  };
  const dy = () => up.getBoundingClientRect().top - down.getBoundingClientRect().top;

  const tl = gsap.timeline({
    scrollTrigger: { trigger: fig, start: 'top 78%', end: 'center 42%', scrub: 0.6, invalidateOnRefresh: true },
    defaults: { ease: 'power2.out' },
  });
  tl.from(stay, { scaleY: 0, transformOrigin: '50% 100%', stagger: 0.25, duration: 0.4 });
  moved.forEach((el, i) => {
    const at = 1.1 + i * 0.55;
    tl.from(el, { x: () => dx(el), y: () => dy(), opacity: 0, duration: 0.15 }, at);
    tl.from(el, { x: () => dx(el), y: () => dy(), duration: 0.45, ease: 'power3.inOut', immediateRender: false }, at + 0.2);
  });
}

function gateFig() {
  const fig = $('[data-fig="gate"]');
  if (!fig) return;
  const calls = $$('[data-call]', fig);
  const bar = $('.wall-bar', fig);
  const label = $('.wall-label', fig);
  const vertical = window.matchMedia('(min-width: 720px)').matches;
  const tl = gsap.timeline({ scrollTrigger: { trigger: fig, start: 'top 75%', end: 'center 45%', scrub: 0.6 } });
  tl.from(calls.slice(0, -1), { opacity: 0, x: vertical ? -16 : 0, y: vertical ? 0 : 10, stagger: 0.2, duration: 0.3 })
    .from(bar, vertical ? { scaleY: 0, duration: 0.5 } : { scaleX: 0, duration: 0.5 })
    .from(label, { opacity: 0, duration: 0.3 }, '<0.2')
    .from(calls.slice(-1), { opacity: 0, x: vertical ? 16 : 0, y: vertical ? 0 : 10, duration: 0.3 });
}

function cadenceFig() {
  const fig = $('[data-fig="cadence"]');
  if (!fig) return;
  const seq = $('[data-seq]', fig);
  if (seq) whenVisible(seq, () => seq.classList.add('is-playing'), () => seq.classList.remove('is-playing'));
  $$('[data-shot]', fig).forEach((frame) => {
    const img = $('img', frame);
    gsap.fromTo(frame, { clipPath: 'inset(14% 8% 14% 8%)' }, {
      clipPath: 'inset(0% 0% 0% 0%)', ease: 'none',
      scrollTrigger: { trigger: frame, start: 'top 95%', end: 'top 35%', scrub: 0.5 },
    });
    if (img) gsap.fromTo(img, { scale: 1.14 }, {
      scale: 1, ease: 'none',
      scrollTrigger: { trigger: frame, start: 'top 95%', end: 'top 35%', scrub: 0.5 },
    });
  });
}

function sentinelFig() {
  const svg = $<SVGSVGElement>('[data-transit]');
  if (!svg) return;
  svg.unpauseAnimations();
  whenVisible(svg, () => svg.unpauseAnimations(), () => svg.pauseAnimations(), '100px');
  const routes = $$<SVGPathElement>('.route', svg);
  routes.forEach((p) => {
    const len = p.getTotalLength();
    gsap.fromTo(p, { strokeDasharray: len, strokeDashoffset: len }, {
      strokeDashoffset: 0, duration: 1.8, ease: 'power2.inOut',
      scrollTrigger: { trigger: svg, start: 'top 80%', once: true },
    });
  });
  gsap.from($$('.stop', svg), {
    scale: 0, transformOrigin: '50% 50%', duration: 0.5, ease: 'back.out(2)', stagger: 0.05, delay: 0.8,
    scrollTrigger: { trigger: svg, start: 'top 80%', once: true },
  });
}

function labFig() {
  const svg = $('[data-draw]');
  if (!svg) return;
  $$<SVGPathElement>('path', svg).forEach((p, i) => {
    const len = p.getTotalLength();
    gsap.fromTo(p, { strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, {
      strokeDashoffset: 0, ease: 'none',
      scrollTrigger: { trigger: svg, start: `top ${85 - i * 4}%`, end: 'bottom 45%', scrub: 0.6 },
    });
  });
}

function hoverDetails() {
  const mast = $('[data-masthead]');
  if (!mast || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  gsap.to(mast, {
    yPercent: 28,
    ease: 'none',
    scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
  });
}

function startMotion() {
  root.classList.remove('motion-off');
  root.classList.add('motion');
  startLenis();
  ctx = gsap.context(() => {
    intro();
    splits();
    reveals();
    counters();
    councilFig();
    ramFig();
    gateFig();
    cadenceFig();
    sentinelFig();
    labFig();
    hoverDetails();
  });
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

function stopMotion() {
  ctx?.revert();
  ctx = null;
  observers.splice(0).forEach((o) => o.disconnect());
  stopLenis();
  root.classList.remove('motion');
  root.classList.add('motion-off');
  $$('.is-playing').forEach((el) => el.classList.remove('is-playing'));
  $<SVGSVGElement>('[data-transit]')?.pauseAnimations();
  $$('.is-split').forEach((el) => el.classList.remove('is-split'));
}

function motionToggle() {
  const btn = $<HTMLButtonElement>('[data-motion-toggle]');
  const state = $('[data-motion-state]');
  if (!btn || !state) return;
  const sync = () => {
    const on = root.classList.contains('motion');
    btn.setAttribute('aria-pressed', String(on));
    state.textContent = on ? 'on' : 'off';
  };
  btn.addEventListener('click', () => {
    const on = root.classList.contains('motion');
    try { localStorage.setItem('motion', on ? 'off' : 'on'); } catch {}
    if (on) stopMotion(); else startMotion();
    sync();
  });
  sync();
}

/* ---------------------------------------------------------------- boot */

clock();
daysLeft();
copyEmail();
gridOverlay();
header();
anchors();
if (root.classList.contains('motion')) startMotion();
else $<SVGSVGElement>('[data-transit]')?.pauseAnimations();
motionToggle();
