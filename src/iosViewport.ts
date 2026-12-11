/**
 * Work around an iOS 26+ WebKit bug in home-screen web apps.
 *
 * When the on-screen keyboard opens, iOS scrolls the page to keep the text box in
 * view. After it closes, WebKit can leave the page scrolled (window.scrollY and
 * visualViewport.offsetTop stuck above 0). The page is then drawn shifted, and taps
 * on fixed layers like the task sheet are hit-tested at the wrong height, so a tap
 * on one subtask lands on the one below. This lasts until something scrolls the
 * page back, which can be a long time after the keyboard was last used.
 *
 * The page itself never scrolls in this app (each pane scrolls inside), so snap it
 * back to the top whenever it's off and no text box is in use.
 */
export function keepPageAtTop() {
  const vv = window.visualViewport;

  const typing = () => {
    const el = document.activeElement;
    return el instanceof HTMLElement && el.matches('input, textarea, select, [contenteditable="true"]');
  };

  const reset = () => {
    if (typing()) return;
    // Pinch-zoomed in: moving around is the user's doing, leave it alone.
    if (vv && vv.scale > 1.01) return;
    const off = window.scrollY !== 0 || window.scrollX !== 0 || (vv && (vv.offsetTop !== 0 || vv.offsetLeft !== 0));
    if (off) window.scrollTo(0, 0);
  };

  // Focus may be moving straight to another text box; check once it has settled.
  document.addEventListener('focusout', () => setTimeout(reset, 0));
  // The keyboard's close animation ends with a viewport resize.
  vv?.addEventListener('resize', reset);
  vv?.addEventListener('scroll', reset);
  // Element scrolling doesn't reach window, so this fires only for the page itself.
  window.addEventListener('scroll', reset, { passive: true });
  // Returning to the app after it was in the background.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reset());
  window.addEventListener('pageshow', reset);
  reset();
}
