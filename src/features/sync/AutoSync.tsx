import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/lib/auth';
import { visionBackgroundPass } from '@/lib/cloud/vision';
import { syncNow } from '@/lib/sync';

const SYNC_MS = 60_000;
const VISION_MS = 20_000;

/**
 * While signed in: syncs on sign-in, on returning to the app and every minute, and runs the
 * Seam Vision background pass (auto-analyse finished matches, pick up finished analyses and
 * fill in the score) every 20 s. Silent on failure — being offline on court is normal.
 */
export function AutoSync() {
  const { session } = useAuth();
  const syncing = useRef(false);

  useEffect(() => {
    if (!session) return;
    const sync = (): void => {
      if (syncing.current) return;
      syncing.current = true;
      syncNow()
        .catch(() => undefined)
        .finally(() => {
          syncing.current = false;
        });
    };
    const vision = (): void => {
      visionBackgroundPass().catch(() => undefined);
    };
    sync();
    vision();
    const a = setInterval(sync, SYNC_MS);
    const b = setInterval(vision, VISION_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        sync();
        vision();
      }
    });
    return () => {
      clearInterval(a);
      clearInterval(b);
      sub.remove();
    };
  }, [session]);

  return null;
}
