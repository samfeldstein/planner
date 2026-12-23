// The page script, outside the island, so a release whose island is broken can still show a message and be replaced by
// a later one.

import { updater } from './app-updater.js';
import { pageMode } from './env.js';

const BOOT_ERROR_AFTER = 5000;

const mode = pageMode();
if (mode === 'insecure') {
  const url = new URL(location.href);
  url.protocol = 'https:';
  location.replace(url);
} else if (mode === 'gate') {
  document.getElementById('gate').hidden = false;
} else {
  updater.start();
  // App.svelte hides this again if it only took long.
  setTimeout(() => {
    if (!document.getElementById('app')) document.getElementById('bootError').hidden = false;
  }, BOOT_ERROR_AFTER);
}
