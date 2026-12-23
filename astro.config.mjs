import svelte from '@astrojs/svelte';
import { defineConfig } from 'astro/config';
import stampRelease from './tools/stamp.mjs';

export default defineConfig({
  site: 'https://planner.samfeldstein.com',
  output: 'static',
  outDir: './dist',
  build: { assets: 'assets' },
  integrations: [svelte(), stampRelease()],
  // host: a phone on the same Wi-Fi can open the dev server.
  server: { port: 8766, host: true },
  devToolbar: { enabled: false },
  security: {
    // Built pages only (dev has no CSP). Astro adds script-src and style-src: 'self' plus hashes of its own inline code,
    // so a style="…" attribute or a <style> element added at runtime is blocked.
    csp: {
      directives: [
        "default-src 'self'",
        // The push Worker: PUSH_URL in src/js/features/badge.js (tools/check-build.mjs checks they match).
        "connect-src 'self' https://planner-push.samfeldstein.workers.dev",
        "img-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
    },
  },
});
