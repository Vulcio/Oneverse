/**
 * Whether a dialog, or a panel over the page, is open: it has the keys, and
 * the page's own shortcuts wait. One that's closing (its animation still
 * running) no longer counts: a key pressed right after is the page's.
 */
export function dialogOpen(): boolean {
  return document.querySelector("[role=dialog]:not([data-closed])") !== null;
}
