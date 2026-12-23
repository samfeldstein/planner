// What this copy of the page may do. boot.js (the page script) and App.svelte (the island) both ask here, so they
// can't disagree.
// 'insecure': a public address over http. Another origin, with no service worker: boot.js goes to https.
// 'gate': a browser tab. Show the install guide and write nothing, so two datasets can't drift apart.
// 'run': the installed app, or a local host.

import { isLocalHost, needsInstall } from './ui/install.js';

export function runMode({ hostname, standalone, secure }) {
  if (!secure && !isLocalHost(hostname)) return 'insecure';
  return needsInstall({ hostname, standalone }) ? 'gate' : 'run';
}

export const pageMode = () => runMode({
  hostname: location.hostname,
  standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  secure: window.isSecureContext,
});
