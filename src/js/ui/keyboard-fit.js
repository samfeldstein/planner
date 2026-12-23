// Keeps the sheet and the Options screen above the iOS keyboard, through CSS variables on the root element.
// `typing` says whether a text field or control has focus; the sheet's Save and Done taps ask the same question.

export function init({ typing }) {
  // iOS overlays the keyboard instead of resizing the layout, and pans the visible area to the
  // focused field. So the sheet follows the visible area (--vv-top, --vvh) rather than the layout.
  // Only while a field has focus: iOS 26 can leave offsetTop and height stuck after the keyboard closes.
  const FORM_BAR = 56; // the floating prev/next/done strip above the keyboard isn't in the viewport
  const vv = window.visualViewport;
  if (vv) {
    // A field just focused is kept in view as the keyboard rises: the sheet (or the Options screen,
    // which follows the visible area the same way) shrinks in steps while it animates, so each fit in
    // the next second scrolls it until the field clears the keyboard and its form bar. After that it
    // scrolls freely.
    let revealUntil = 0;
    const reveal = () => {
      const el = document.activeElement;
      const pane = el?.closest?.('#sheet, dialog.screen');
      if (!pane?.open || el === pane) return;
      const box = pane.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const bottom = box.bottom - FORM_BAR - 12;
      if (r.bottom > bottom) pane.scrollTop += r.bottom - bottom;
      else if (r.top < box.top + 12) pane.scrollTop -= box.top + 12 - r.top;
    };
    const fit = () => {
      const root = document.documentElement.style;
      const on = typing();
      const top = on ? Math.max(0, vv.offsetTop) : 0;
      const height = on ? vv.height : window.innerHeight;
      const kb = on ? Math.max(0, window.innerHeight - (top + vv.height)) : 0;
      const open = kb > 100;
      root.setProperty('--kb', `${kb}px`);
      root.setProperty('--vvh', `${height}px`);
      root.setProperty('--vv-top', `${top}px`);
      root.setProperty('--kb-open', open ? '1' : '0');
      root.setProperty('--kb-pad', open ? `${FORM_BAR}px` : '0px');
      if (open && Date.now() < revealUntil) reveal(); // reading the boxes lays out the new sizes first
    };
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    document.addEventListener('focusin', () => { revealUntil = Date.now() + 1000; fit(); });
    document.addEventListener('focusout', () => setTimeout(fit, 150));
    fit();
  }
}
