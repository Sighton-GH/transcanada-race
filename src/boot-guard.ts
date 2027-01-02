/**
 * The page says it is preparing the drive before any of the game's code has run, so a bundle that never arrives
 * (offline, a flaky mobile connection, an ad-blocker, a stale deploy) would leave that line on screen for good with
 * nothing to click. This watches the boot text and, if the game has not replaced the boot screen after a while,
 * says so and offers a reload. The interface replaces #app's contents as soon as the bundle runs (src/ui/interface.ts),
 * so a screen that still shows the boot markup means the bundle itself did not start.
 */
export const BOOT_GUARD_MS = 15_000;

/** Replaces the boot screen's "Preparing your drive…" line after `afterMs` unless the game has taken the page over. */
export function armBootGuard(doc: Document = document, afterMs = BOOT_GUARD_MS, reload: () => void = () => location.reload()): () => void {
  const boot = doc.querySelector('#app .boot');
  if (!boot) return () => undefined;
  const preparing = [...boot.querySelectorAll('p')].find(paragraph => /Preparing your drive/.test(paragraph.textContent ?? ''));
  if (!preparing) return () => undefined;
  const timer = setTimeout(() => {
    if (!boot.isConnected) return;
    // The guard cannot tell a dropped connection from an ad-blocker, a stale deploy or a browser that cannot run the
    // bundle, so it names the two a player can act on instead of guessing which one it was.
    preparing.textContent = 'The game did not start. Check your connection, or open the game in a current browser.';
    const retry = doc.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', reload);
    boot.insertBefore(retry, preparing.nextSibling);
  }, afterMs);
  return () => clearTimeout(timer);
}

if (typeof document !== 'undefined') armBootGuard();
