import { daysUntil } from './days';
import { startArt } from './art/engine';

const root = document.documentElement;
const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T>(s);

const days = $<HTMLElement>('[data-days]');
if (days?.dataset.deadline) days.textContent = String(daysUntil(days.dataset.deadline));

document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
  const label = $('[data-copy-label]', btn);
  if (!label) return;
  let timer = 0;
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy ?? '');
      label.textContent = 'Copied';
    } catch {
      label.textContent = 'Press Ctrl+C to copy';
      const target = btn.parentElement?.querySelector('a');
      if (target) getSelection()?.selectAllChildren(target);
    }
    clearTimeout(timer);
    timer = window.setTimeout(() => { label.textContent = 'Copy email'; }, 1800);
  });
});

const moving = () => root.classList.contains('live');

function toggle(art: { play: () => void } | null) {
  const btn = $<HTMLButtonElement>('[data-motion-toggle]');
  const label = $('[data-motion-label]');
  if (!btn || !label) return;
  const sync = () => {
    const on = moving();
    label.textContent = on ? 'Pause the art' : 'Play the art';
    btn.toggleAttribute('data-paused', !on);
  };
  btn.addEventListener('click', () => {
    const on = moving();
    root.classList.toggle('live', !on);
    root.classList.toggle('still', on);
    try { localStorage.setItem('art-motion', on ? 'off' : 'on'); } catch {}
    sync();
    art?.play();
  });
  sync();
}

const canvas = $<HTMLCanvasElement>('[data-field]');
if (canvas && root.classList.contains('gl')) {
  startArt({ canvas, moving })
    .then((art) => toggle(art))
    .catch((err) => {
      console.warn('Glyph art unavailable, showing stills.', err);
      root.classList.remove('gl', 'art-ready');
      root.classList.add('no-gl');
    });
} else {
  toggle(null);
}
