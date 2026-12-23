// The update flow: registers sw.js, checks for releases, and decides when a new one takes over. An installed iOS app
// is usually resumed, not relaunched, so it checks on resume too. A release takes over only while the app is hidden
// with no dialog open, so nothing changes under someone's hands. Once another release's worker has the page, the page
// reloads onto it as soon as no dialog is open. The Options button overrides both waits.
// No DOM here: app-updater.js makes the one instance with the real browser objects.

const CHECK_EVERY = 10 * 60 * 1000;

// Resolves once the worker's install is over: true if it worked, false if it failed.
function installOver(worker) {
  return new Promise((resolve) => {
    const look = () => { if (worker.state !== 'installing') resolve(worker.state !== 'redundant'); };
    worker.addEventListener('statechange', look);
    look();
  });
}

// version is this page's release, and releaseOf(worker) resolves with a worker's.
export function createUpdater({ sw, doc, version, releaseOf, reload, dialogOpen, now = () => Date.now() }) {
  const supported = Boolean(sw);
  let reg = null; // the registration the browser last answered with
  let lastCheck = -Infinity;
  let stale = false; // another release's worker has the page, so the page is running old code
  let forced = false; // the button was pressed, and is switching releases
  let reloading = false;

  function settle() {
    if (dialogOpen() && !forced) return;
    if (stale) {
      if (!reloading) reload();
      reloading = true;
    } else if (reg?.waiting && sw.controller && (doc.visibilityState === 'hidden' || forced)) {
      // Its controllerchange brings the reload. A page with no worker leaves it alone: the browser activates it.
      reg.waiting.postMessage('SKIP_WAITING');
    }
  }

  // Asked at every check, not kept from the first: when a first install fails, the browser throws the registration
  // away, and the object the page holds can never update again. Registering what is registered already changes nothing.
  async function register() {
    const found = await sw.register('sw.js', { scope: './', updateViaCache: 'none' });
    if (found === reg) return;
    reg = found;
    found.addEventListener('updatefound', async () => {
      const worker = found.installing;
      if (worker && await installOver(worker)) settle();
    });
  }

  // Resolves 'ok' or 'failed'. A new release's install is part of the check.
  async function check(force = false) {
    if (!supported) return 'failed';
    if (!force && now() - lastCheck < CHECK_EVERY) return 'ok';
    lastCheck = now();
    try {
      await register();
      await reg.update();
    } catch {
      return 'failed';
    }
    return !reg.installing || await installOver(reg.installing) ? 'ok' : 'failed';
  }

  // The button. Resolves 'updating', 'latest' or 'failed'. A release already waiting is applied even if the check fails.
  async function checkNow() {
    const result = await check(true);
    forced = stale || Boolean(reg?.waiting && sw.controller); // not left on, or a later release would take over mid-edit
    settle();
    if (forced) return 'updating';
    return result === 'ok' ? 'latest' : 'failed';
  }

  function start() {
    if (!supported) return;
    sw.addEventListener('controllerchange', async () => {
      // The first worker to claim a page that had none is this page's own release, unless a deploy landed in between,
      // so ask. A worker that can't be asked counts as another release: the reload gets the page that worker serves.
      const worker = sw.controller;
      if (!worker) return;
      try {
        if (await releaseOf(worker) !== version) stale = true;
      } catch {
        stale = true;
      }
      settle();
    });
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') settle();
      else check();
    });
    check(true);
  }

  return { supported, start, check, checkNow };
}
