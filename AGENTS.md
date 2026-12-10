## Project

Thomas Maynard's portfolio, direction C ("Code light", branch `direction-c-code-light`). Astro static site, one page.
The previous Editorial direction is kept on `Toom68/portfolio-editorial`.

- Dev server: `npm run dev` (port 4321, set in `astro.config.mjs`).
- Build: `npm run build` (static output in `dist/`). Preview: `npm run preview`.
- Astro is pinned to 7.3.8 on purpose: 7.4.13 and 7.4.14 fail `astro build` on Windows with
  "Cannot find the built path for /src/...astro?astro&type=script..." for any component `<script>`.
- Fonts are self-hosted from Fontsource (all OFL): Gloock (display), Instrument Sans (text), JetBrains Mono (glyph atlas, code).

## The art

- One fixed WebGL2 canvas (`src/scripts/art/`) draws everything. Elements with `data-art="orca|type|council|pod|gate|wave|river"`
  are boxes the shader draws into; `data-src` picks which code text fills them.
- Two passes: a cell pass (one fragment per glyph cell: light + focus) and a glyph pass (draws characters from the atlas,
  bloom and depth of field from the cell texture's mips). `type` boxes are drawn crisp from a mask of the real HTML text.
- Glyph text is real code from the public repos in `public/code/*.txt`, made by `node scripts/fetch-code.mjs` (needs `gh`).
  Lines mentioning keys/tokens/secrets are dropped.
- Shaders compile with `KHR_parallel_shader_compile`; D3D translation took ~2 s when it blocked the main thread.
- Fallbacks: no WebGL2, a failed compile, or a software renderer (SwiftShader etc.) switch `html` to `no-gl` and show the stills in
  `public/art/*.webp`. Regenerate the stills from a running dev server with a Puppeteer script that sets
  `localStorage['art-motion']='off'`, scrolls each `[data-art]` box into view and screenshots it (`captureBeyondViewport: false`).
- Reduced motion or the header "Pause the art" button: `html.still`, one static frame, re-rendered only on scroll/resize.
- Line widths in the shader must be at least about one cell (~14px) or they vanish; keep object brightness under ~1.5 or the tonemap
  flattens shapes into blobs.

## Checks

- Copy: first person, plain, no em dashes, every claim checkable against the READMEs.
- `node ~/.agents/skills/design-taste-frontend/scripts/copy-lint.mjs dist/index.html --kind software`
- Lighthouse against `npm run preview`.
