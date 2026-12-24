import { useEffect } from 'react';
import { AppState } from 'react-native';
import { recoverRecordings } from '@/lib/video/recovery';
import { useAppStore } from '@/store/useAppStore';

/**
 * Puts video lost to a crash or a dead battery back into its match, when the app opens and each
 * time it returns to the foreground. Works signed out and offline.
 */
export function RecordingRecovery() {
  useEffect(() => {
    const recover = (): void => {
      // The saved matches must be loaded first, or every recording would look like a stranger's.
      if (useAppStore.persist.hasHydrated()) recoverRecordings().catch(() => undefined);
    };
    recover();
    const unsubscribe = useAppStore.persist.onFinishHydration(recover);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && recover());
    return () => {
      unsubscribe();
      sub.remove();
    };
  }, []);
  return null;
}
