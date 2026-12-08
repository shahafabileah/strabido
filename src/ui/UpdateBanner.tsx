import { useEffect, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';

let registered = false;

/**
 * The app always starts from the cached copy (instant, works offline). New versions
 * download in the background; checks happen on launch and whenever the app comes
 * back to the foreground. When one is ready we offer a reload instead of forcing it.
 */
export function UpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false);

  useEffect(() => {
    if (registered) return;
    registered = true;
    registerSW({
      onNeedRefresh: () => setNeedRefresh(true),
      onRegisteredSW(_url, registration) {
        if (!registration) return;
        const check = () => {
          if (document.visibilityState === 'visible' && navigator.onLine) registration.update().catch(() => {});
        };
        document.addEventListener('visibilitychange', check);
        setInterval(check, 60 * 60 * 1000);
      },
    });
  }, []);

  if (!needRefresh) return null;
  return (
    <div class="update-banner">
      <span>New version available</span>
      <div class="actions">
        <button class="small" onClick={() => setNeedRefresh(false)}>
          Later
        </button>
        <button class="primary small" onClick={applyUpdate}>
          Reload
        </button>
      </div>
    </div>
  );
}

/**
 * Activate the waiting version, then reload into it. We don't rely on the plugin's
 * reload, which waits for the page's controller to change: a page the worker doesn't
 * control (first visit, hard refresh) never sees that, so the button did nothing.
 */
async function applyUpdate() {
  const reload = () => location.reload();
  const waiting = (await navigator.serviceWorker.getRegistration().catch(() => undefined))?.waiting;
  if (!waiting) return reload();
  waiting.addEventListener('statechange', () => waiting.state === 'activated' && reload());
  waiting.postMessage({ type: 'SKIP_WAITING' });
  // Never leave the button dead: if the new version doesn't take over, reload anyway.
  setTimeout(reload, 3000);
}
