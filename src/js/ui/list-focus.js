// Where keyboard and VoiceOver focus goes when the Today list is redrawn. Every render replaces every row, so focus is
// captured before it and put back after it. components/Today.svelte draws the list and calls these around each render.

const TAP_MS = 2000;

const sectionOf = (node) => node.closest('section')?.className;

export function createListFocus({ list, addBtn }) {
  // Where focus was when the app was left; iOS may clear focus while it's in the background.
  let pendingKey = null;
  function saveKey() {
    pendingKey = captureKey() ?? pendingKey;
  }

  // Focus survives a redraw. A key says what had focus: the Upcoming summary, or a row
  // button (its todo, action, and section), with its row's place among the check-offs (-1 in Upcoming), so a
  // fallback can land on the row's neighbour when the row is gone, even from one of its actions.
  const rowKey = (btn) => ({
    id: btn.closest('[data-id]').dataset.id, act: btn.dataset.act, section: sectionOf(btn), index: rowIndex(btn),
  });
  function captureKey() {
    const node = document.activeElement;
    if (node === addBtn) return { add: true }; // where leaving moves focus when no row or Upcoming is left
    if (!node || !list.contains(node)) return null;
    if (node.tagName === 'SUMMARY') return { summary: sectionOf(node) };
    return node.dataset.act && node.closest('[data-id]') ? rowKey(node) : null;
  }

  // The last tapped check-off button: Safari doesn't focus buttons on tap, and VoiceOver's cursor may
  // not move activeElement. Recorded before the check-off runs, since it renders synchronously.
  let lastTap = null;
  function tapped(btn) {
    lastTap = { key: rowKey(btn), at: performance.now() };
  }

  // The key to restore after this render. A tap's key (focused without scrolling) stands in when
  // nothing has focus; coming back to the app prefers the key saved on leaving. Leaving ignores taps.
  function focusKeyForRender(renderMode) {
    const key = captureKey();
    const resuming = renderMode === 'resume';
    const saved = pendingKey;
    if (resuming) pendingKey = null;
    const quietly = renderMode !== null; // a hidden page, a return, or a day change must not scroll the list
    const active = document.activeElement;
    const free = active === document.body || list.contains(active);
    // (Only a plain render: leaving and a day change ignore taps, and a return uses the key saved on leaving.)
    // A tap on a row other than the focused one wins: a click (or VoiceOver) may not move focus.
    const tap = renderMode === null && free && lastTap && performance.now() - lastTap.at < TAP_MS ? lastTap.key : null;
    if (!key && active === document.body && resuming && saved) return { key: saved, quiet: true };
    if (tap && key?.id !== tap.id) return { key: tap, quiet: true, tapped: true };
    return { key, quiet: quietly };
  }

  // Focus the node and say whether it took: a button in a closed details or a detached node refuses.
  // (A row's action buttons take focus off-screen, and focus slides the row open.)
  function tryFocus(node, opts) {
    if (!node) return false;
    node.focus(opts);
    return document.activeElement === node;
  }

  function restoreFocus(key, quiet) {
    const opts = quiet ? { preventScroll: true } : undefined;
    const q = (sel) => list.querySelector(sel);
    if (key.add) {
      if (document.activeElement !== addBtn) addBtn.focus(opts);
      return;
    }
    if (key.summary) {
      // The list is gone (a day change, a failed save): the first check button, else Upcoming, else +.
      if (!tryFocus(q(`.${key.summary} summary`), opts)) refocus(0, opts);
      return;
    }
    const row = `[data-id="${CSS.escape(key.id)}"]`;
    if (tryFocus(q(`.${key.section} ${row} [data-act="${key.act}"]`), opts)) return;
    if (key.section === 'upcoming') return; // never chase an Upcoming row into the other sections
    // The todo's row in the list (an undone row is back there; a just checked-off one is struck). Not
    // Upcoming: a repeating todo's next instance shares the id.
    tryFocus(q(`.today ${row} .task`), opts);
  }

  // Leaving puts every struck row away, so focus on one moves first, without scrolling, to the nearest unstruck
  // row after it in the list, else before it, else the Upcoming summary, else +. Then the usual key capture keeps it.
  function leaveStruckRow() {
    const from = document.activeElement?.closest?.('.today .row.done');
    if (!from || !list.contains(from)) return;
    const opts = { preventScroll: true };
    const rows = [...list.querySelectorAll('.today .row')];
    const at = rows.indexOf(from);
    const open = (r) => !r.classList.contains('done');
    const order = [...rows.slice(at + 1).filter(open), ...rows.slice(0, at).filter(open).reverse()];
    if (order.some((r) => tryFocus(r.querySelector('.task'), opts))) return;
    if (!tryFocus(list.querySelector('.upcoming summary'), opts)) addBtn.focus(opts);
  }

  const checks = () => [...list.querySelectorAll('[data-act="complete"], [data-act="uncomplete"]')];
  // The place among the check-offs of the today row holding node (its check-off or one of its actions), else -1.
  const rowIndex = (node) => {
    const own = node?.closest?.('.today .row')?.querySelector('.task');
    return own && list.contains(own) ? checks().indexOf(own) : -1;
  };

  // After an action removes a row, keep the keyboard and VoiceOver position useful.
  function refocus(index, opts) {
    const all = checks();
    const at = Math.min(index, all.length - 1);
    // Nearest first; rows that refuse focus are skipped.
    const order = [...all.slice(at), ...all.slice(0, Math.max(at, 0)).reverse()];
    // None left: the Upcoming summary (drawn unless turned off in Options, and in the list, so the next render
    // keeps it), else +.
    if (!order.some((node) => tryFocus(node, opts)) && !tryFocus(list.querySelector('.upcoming summary'), opts)) addBtn.focus(opts);
  }

  return { saveKey, tapped, focusKeyForRender, tryFocus, restoreFocus, leaveStruckRow, checks, refocus };
}
