## Project

Thomas Maynard's portfolio, direction D "Monochrome render" (branch `direction-d-mono-render`). Astro, static output, no UI framework.

- Dev server: `npx astro dev --port 4322` (port is fixed in `astro.config.mjs`).
- Build: `npm run build` (must pass with no errors). Preview: `npx astro preview --port 4323`.
- Glyph streams: `node scripts/fetch-code.mjs` pulls real source from Thomas's public repos with `gh` and writes `public/glyphs/code.txt` (8 bands of 256 x 32 characters, one per object). Never add private repos.

## How the art works

- `src/scripts/render/shaders.ts`: scene pass ray-marches one SDF object per project at one sample per glyph cell; glyph pass draws each cell with a character from that project's code band, contour strokes on silhouettes, and the headings mask.
- `src/scripts/render/renderer.ts`: WebGL2 setup, glyph atlas, slots (`[data-obj]`) and headings (`[data-gtype]`, words in `.gw`) read from the DOM each frame.
- Keep `map()` and `obj()` called from one site each inside loops: ANGLE/D3D inlines every call site and compile time explodes (it was 9 s).
- A one-object program compiles first so the hero draws fast; the full program swaps in when ready (KHR_parallel_shader_compile).
- Software GL (SwiftShader etc.) and failures fall back to `public/glyphs/fallback.png` via `html.no-gl`. `?forcegl` bypasses the software check for headless screenshots. Dev-only: `?obj=N` forces an object, `?notype` hides headings, `?perf` logs compile and frame times.
- Canvas `fontStretch` only takes keywords, so `.gtype` font-stretch must be 62.5%, 75% or 87.5%.

## Verification

- Lighthouse (lighthouse@13.7.0 with system Chrome): mobile 80-87 (varies with machine load; the previous build scored 74-80 under the same load), desktop 98-100; a11y/best-practices/SEO 100.
- Cells: 4x7 css px desktop, 3x5.5 phones (dpr capped at 1.5 there, 30 fps). Three passes: scene (SDF at cell res), cell (picks character by ink density from the band), compose (atlas at full res).
- Taste-skill gate: `node ~/.agents/skills/design-taste-frontend/scripts/gate.mjs dist/index.html` after `npm run build` (waivers in `.taste-skill/waivers.json`).
