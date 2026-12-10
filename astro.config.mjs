// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  site: 'https://toom68.github.io',
  server: { port: 4322 },
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
});
