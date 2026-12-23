// The update flow: registers sw.js, checks for releases, and decides when a new one takes over. An installed iOS app
// is usually resumed, not relaunched, so it checks on resume too. A release takes over, and the page reloads onto it,
// only while the app is hidden with no dialog open, so nothing changes under someone's hands. The Options button
// overrides that.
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

export function createUpdater({ sw, doc, reload, dialogOpen, now = () => Date.now() }) {
  const supported = Boolean(sw);
  let reg = null;
  let lastCheck = -Infinity;
  let controlled = false; // the page has a worker
  let reloadDue = false; // another release's worker took the page over, so the page is running old code
  let forced = false; // the button was pressed, and is switching releases
  let reloading = false;

  function settle() {
    if (dialogOpen() && !forced) return;
    if (reloadDue) {
      if (!reloading) reload();
      reloading = true;
    } else if (reg?.waiting && controlled && (doc.visibilityState === 'hidden' || forced)) {
      reg.waiting.postMessage('SKIP_WAITING'); // its controllerchange brings the reload
    }
  }

  async function register() {
    const found = await sw.register('sw.js', { scope: './', updateViaCache: 'none' });
    if (reg) return; // two checks can register at once
    reg = found;
    reg.addEventListener('updatefound', async () => {
      if (reg.installing && await installOver(reg.installing)) settle();
    });
  }

  // Resolves 'ok' or 'failed'. A new release's install is part of the check.
  async function check(force = false) {
    if (!supported) return 'failed';
    if (!force && now() - lastCheck < CHECK_EVERY) return 'ok';
    lastCheck = now();
    try {
      if (!reg) await register();
      await reg.update();
    } catch {
      return 'failed';
    }
    return !reg.installing || await installOver(reg.installing) ? 'ok' : 'failed';
  }

  // The button. Resolves 'updating', 'latest' or 'failed'. A release already waiting is applied even if the check fails.
  async function checkNow() {
    const result = await check(true);
    forced = reloadDue || Boolean(reg?.waiting && controlled); // not left on, or a later release would take over mid-edit
    settle();
    if (forced) return 'updating';
    return result === 'ok' ? 'latest' : 'failed';
  }

  function start() {
    if (!supported) return;
    controlled = Boolean(sw.controller);
    sw.addEventListener('controllerchange', () => {
      // The first worker to claim a page that had none is this page's own release, not a new one.
      if (controlled) reloadDue = true;
      controlled = true;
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
