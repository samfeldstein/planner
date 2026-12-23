// The page script, outside the island, so a release whose island is broken can still show a message and be replaced by
// a later one.

import { pageMode } from './env.js';
import { startUpdates } from './features/updates.js';
import { afterVisibleFor } from './ui/visible-time.js';

const BOOT_ERROR_AFTER = 5000;

const mode = pageMode();
if (mode === 'insecure') {
  const url = new URL(location.href);
  url.protocol = 'https:';
  location.replace(url);
} else if (mode === 'gate') {
  document.getElementById('gate').hidden = false;
} else {
  startUpdates({ sw: navigator.serviceWorker, doc: document });
  // Five seconds in view with no app. App.svelte hides this again if the start only took long.
  afterVisibleFor(document, BOOT_ERROR_AFTER, () => {
    if (!document.getElementById('app')) document.getElementById('bootError').hidden = false;
  });
}
