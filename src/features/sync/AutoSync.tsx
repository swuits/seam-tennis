import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/lib/auth';
import { emptyMediaTrash, uploadPass } from '@/lib/cloud/uploads';
import { refreshVision, visionBackgroundPass } from '@/lib/cloud/vision';
import { syncNow } from '@/lib/sync';
import { useAppStore } from '@/store/useAppStore';

const SYNC_MS = 60_000;
const VIDEO_MS = 20_000;
const quiet = (work: Promise<unknown>): void => void work.catch(() => undefined);

/** Analysis results can be dropped from a full device; fetch one back at a time. */
async function restoreDroppedResults(tried: Set<string>): Promise<void> {
  const missing = Object.entries(useAppStore.getState().vision).find(([id, v]) => v.status === 'done' && v.jobId && !v.result && !tried.has(id));
  if (!missing) return;
  tried.add(missing[0]);
  await refreshVision(missing[0]);
}

/**
 * While signed in: syncs on sign-in, every minute, and when the app is opened or left; uploads
 * waiting video, analyses finished matches and removes deleted video every 20 s. Quiet on failure,
 * because being offline on court is normal: Storage & sync shows what is still waiting.
 */
export function AutoSync() {
  const { session } = useAuth();
  const uid = session?.user.id ?? null;

  useEffect(() => {
    const trash = () => quiet(emptyMediaTrash(uid));
    if (!uid) {
      if (useAppStore.persist.hasHydrated()) trash();
      return useAppStore.persist.onFinishHydration(trash);
    }
    const tried = new Set<string>();
    const sync = () => quiet(syncNow());
    const video = () => {
      // Not before the first sync has made this device show this account's recordings.
      if (useAppStore.getState().sync.accountId !== uid) return;
      quiet(visionBackgroundPass());
      quiet(uploadPass());
      quiet(restoreDroppedResults(tried));
      trash();
    };
    quiet(syncNow().finally(video));
    const timers = [setInterval(sync, SYNC_MS), setInterval(video, VIDEO_MS)];
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' || s === 'background') sync();
      if (s === 'active') video();
    });
    return () => {
      timers.forEach(clearInterval);
      sub.remove();
    };
  }, [uid]);

  return null;
}
