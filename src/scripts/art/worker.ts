// The art worker: owns the OffscreenCanvas and every WebGL call, so context creation,
// shader compiles and frames never block the page's main thread.
import { createRenderer, type Renderer, type Frame, type Size } from './renderer';

type Msg =
  | { type: 'init'; canvas: OffscreenCanvas; glyphs: ImageBitmap; origin: string; size: Size }
  | { type: 'resize'; size: Size }
  | { type: 'typeAtlas'; img: ImageBitmap }
  | { type: 'frame'; frame: Frame };

let renderer: Renderer | null = null;
let pendingType: ImageBitmap | null = null;
let pendingSize: Size | null = null;
let drawn = false;

self.onmessage = async (e: MessageEvent<Msg>) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      renderer = await createRenderer(m.canvas, m.glyphs, m.origin);
      renderer.resize(pendingSize ?? m.size);
      if (pendingType) renderer.setType(pendingType);
      postMessage({ type: 'ready' });
    } catch (err) {
      postMessage({ type: 'error', message: String(err) });
    }
  } else if (m.type === 'resize') {
    if (renderer) renderer.resize(m.size); else pendingSize = m.size;
  } else if (m.type === 'typeAtlas') {
    if (renderer) renderer.setType(m.img); else pendingType = m.img;
  } else if (m.type === 'frame' && renderer) {
    renderer.render(m.frame);
    if (!drawn) { drawn = true; postMessage({ type: 'drawn' }); }
  }
};
