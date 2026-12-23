// The one updater, with the real browser objects. boot.js starts it; Options' button uses it.

import { createUpdater } from './features/updates.js';

export const updater = createUpdater({
  sw: navigator.serviceWorker, // undefined over plain http, such as a phone on the dev server
  doc: document,
  reload: () => location.reload(),
  dialogOpen: () => Boolean(document.querySelector('dialog[open]')),
});
