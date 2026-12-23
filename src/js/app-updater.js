// The one updater, with the real browser objects. boot.js starts it; Options' button uses it.

import { createUpdater } from './features/updates.js';

// Asks a worker which release it is; sw.js answers on the port.
function releaseOf(worker) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => { port1.close(); resolve(event.data); };
    worker.postMessage('VERSION', [port2]);
  });
}

export const updater = createUpdater({
  sw: navigator.serviceWorker, // undefined over plain http, such as a phone on the dev server
  doc: document,
  version: document.querySelector('meta[name="planner-version"]').content, // empty in dev, so dev reloads once
  releaseOf,
  reload: () => location.reload(),
  dialogOpen: () => Boolean(document.querySelector('dialog[open]')),
});
