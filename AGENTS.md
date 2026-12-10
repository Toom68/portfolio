## Project

Thomas Maynard's portfolio, direction A ("Editorial"). Astro static site, one page.

- Dev server: `npm run dev` (port 4321, set in `astro.config.mjs`).
- Build: `npm run build` (static output in `dist/`). Preview: `npm run preview`.
- Astro is pinned to 7.3.8 on purpose: 7.4.13 and 7.4.14 fail `astro build` on Windows with
  "Cannot find the built path for /src/...astro?astro&type=script..." for any component `<script>`.
- Fonts are self-hosted from the Fontsource packages (all OFL): Schibsted Grotesk, Newsreader, IBM Plex Mono.
- Motion lives in `src/scripts/main.ts` (GSAP + ScrollTrigger + SplitText, Lenis). Hidden start states are
  CSS under `html.motion`; `html.motion-off` (reduced motion or the header toggle) shows everything static.
  When animating something whose CSS start state uses `transform`, reset `y: 0` in GSAP or the parsed
  CSS offset stays applied.
- Copy rules: first person, plain, no em dashes, every claim checkable against the project READMEs.

## Documentation

Full Astro documentation: https://docs.astro.build
