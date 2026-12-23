// The update flow: registers sw.js, checks for releases, and decides when a new one takes over. An installed iOS app
// is usually resumed, not relaunched, so it checks on resume too.
// One rule protects what someone is doing: nothing switches or reloads under an open dialog, and every text field is in
// one. A waiting release takes over when the app is hidden with no dialog open, or when Update now is tapped in Options,
// which closes itself first. Once a worker has taken over a page that had one, the page reloads: at once if no dialog is
// open, otherwise the next time the app is hidden with none open. (The first worker to claim a page that had none is
// asked which release it is, and the page reloads only if that isn't its own.)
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
  let controlled = false; // the page has had a worker
  let stale = false; // the page must reload: a worker took it over, or the first to claim it is another release
  let reloading = false;

  // asked: Update now was tapped, so the app need not be hidden. Nothing is remembered from one call to the next.
  function settle(asked = false) {
    if (dialogOpen()) return;
    if (stale) {
      if (!reloading) reload();
      reloading = true;
    } else if (reg?.waiting && sw.controller && (asked || doc.visibilityState === 'hidden')) {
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

  // The button's check. Resolves 'ready', 'latest' or 'failed', and changes nothing: the answer can come long after the
  // press, with a sheet open by then. A release already waiting is ready even if the check failed.
  async function checkNow() {
    const result = await check(true);
    if (stale || (reg?.waiting && sw.controller)) return 'ready';
    return result === 'ok' ? 'latest' : 'failed';
  }

  // Update now, tapped after 'ready'. Options closes itself first; under any other open dialog this does nothing.
  const apply = () => settle(true);

  function start() {
    if (!supported) return;
    controlled = Boolean(sw.controller);
    sw.addEventListener('controllerchange', async () => {
      const worker = sw.controller;
      if (!worker) return;
      if (controlled) {
        // A takeover. Reload without asking which release it is: the answer could be lost when iOS suspends the app,
        // and a reload onto the same release, after a rollback, costs nothing.
        stale = true;
      } else {
        // The first worker to claim a page that had none is this page's own release, unless a deploy landed in
        // between, so ask. One that can't be asked counts as another release.
        controlled = true;
        try {
          if (await releaseOf(worker) !== version) stale = true;
        } catch {
          stale = true;
        }
      }
      settle();
    });
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') settle();
      else check();
    });
    check(true);
  }

  return { supported, start, check, checkNow, apply };
}
