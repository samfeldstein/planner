// Keeps the list behind an open dialog from scrolling. The list scrolls inside #app, not the page;
// iOS Safari can let a drag scroll content under a modal <dialog>, so #app stops scrolling while one
// is open (overflow: hidden keeps its scroll position). Watching the `open` attribute covers every
// dialog and every way of closing one without touching the code that opens them.

export function init() {
  const app = document.getElementById('app');

  // On close, also undo any page scroll iOS may leave after the keyboard (unchecked; the old unlock always
  // restored it), which would shift #app.
  const sync = () => {
    const open = Boolean(document.querySelector('dialog[open]'));
    app.style.overflowY = open ? 'hidden' : '';
    if (!open && document.scrollingElement.scrollTop) window.scrollTo(0, 0);
  };

  // A dialog with nothing of its own to scroll must not move at all; one that scrolls keeps working.
  // Fields are exempt so caret and selection drags still work.
  function guard(e) {
    const dialog = e.currentTarget;
    if (e.target.closest('input, select, textarea, [contenteditable]')) return;
    if (dialog.scrollHeight <= dialog.clientHeight) e.preventDefault();
  }

  const observer = new MutationObserver(sync);
  for (const dialog of document.querySelectorAll('dialog')) {
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    dialog.addEventListener('touchmove', guard, { passive: false });
  }
  sync();
}
