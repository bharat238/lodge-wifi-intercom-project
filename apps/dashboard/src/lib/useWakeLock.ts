import { useEffect } from 'react';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined') {
      return;
    }

    const nav = navigator as unknown as NavigatorWithWakeLock;
    if (!nav.wakeLock) {
      return;
    }

    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const requestLock = async (): Promise<void> => {
      try {
        const acquired = await nav.wakeLock?.request('screen');
        if (cancelled) {
          await acquired?.release();
          return;
        }
        sentinel = acquired ?? null;
      } catch {
        // Wake lock may be denied by power-saver settings or unsupported browser
      }
    };

    void requestLock();

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        void requestLock();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (sentinel) {
        void sentinel.release().catch(() => undefined);
      }
    };
  }, [enabled]);
}
