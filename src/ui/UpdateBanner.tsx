import { useEffect, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';

let updateSW: ((reload?: boolean) => Promise<void>) | null = null;

/**
 * The app always starts from the cached copy (instant, works offline). New versions
 * download in the background; checks happen on launch and whenever the app comes
 * back to the foreground. When one is ready we offer a reload instead of forcing it.
 */
export function UpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false);

  useEffect(() => {
    if (updateSW) return;
    updateSW = registerSW({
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
      <span>A new version of Strabido is ready.</span>
      <button class="primary small" onClick={() => updateSW?.(true)}>
        Reload
      </button>
      <button class="small" onClick={() => setNeedRefresh(false)}>
        Later
      </button>
    </div>
  );
}
