// The page's whole part in an update: it looks. At launch and on each return to view it registers sw.js and asks the
// browser to check it (an installed iOS app is usually resumed, not relaunched). A new release installs beside the
// running one and waits, and the browser starts it the next time the app is launched fresh. The page never asks a
// worker to take over and no update reloads it, so nothing can change under someone's hands. (The one reload left in
// the app is App.svelte's, when another window of it upgrades the database.)
// It registers at every check and keeps nothing: when a first install fails the browser throws the registration away,
// and registering what is registered already changes nothing.
// No DOM here: boot.js passes the real browser objects.

export function startUpdates({ sw, doc }) {
  if (!sw) return; // plain http, such as a phone on the dev server
  const check = async () => {
    try {
      const reg = await sw.register('sw.js', { scope: './', updateViaCache: 'none' });
      await reg.update();
    } catch {
      // Offline, or sw.js couldn't be fetched. (A release whose files fail the worker's own checks fails later, inside
      // the browser, and never gets here.) Either way the browser keeps what it has and the next check tries again.
    }
  };
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') check(); });
  check();
}
