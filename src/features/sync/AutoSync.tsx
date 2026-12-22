import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/lib/auth';
import { syncNow } from '@/lib/sync';

const INTERVAL_MS = 60_000;

/** Syncs on sign-in, when the app returns to the foreground and once a minute. Silent on failure (offline is normal on court). */
export function AutoSync() {
  const { session } = useAuth();
  const running = useRef(false);

  useEffect(() => {
    if (!session) return;
    const run = (): void => {
      if (running.current) return;
      running.current = true;
      syncNow()
        .catch(() => undefined)
        .finally(() => {
          running.current = false;
        });
    };
    run();
    const id = setInterval(run, INTERVAL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [session]);

  return null;
}
