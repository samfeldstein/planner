// Calls fn once the page has been in view for ms in one stretch. Time out of view doesn't count: iOS suspends a hidden
// app and its timers come due on return, so a plain timer would call a start that was only interrupted a failed one.

export function afterVisibleFor(doc, ms, fn, { set = setTimeout, clear = clearTimeout } = {}) {
  let timer;
  const done = () => {
    doc.removeEventListener('visibilitychange', arm);
    fn();
  };
  function arm() {
    clear(timer);
    if (doc.visibilityState === 'visible') timer = set(done, ms);
  }
  doc.addEventListener('visibilitychange', arm);
  arm();
}
