import { useSyncExternalStore } from 'react';
import { useAppStore } from './useAppStore';

/** True once saved data has been read from this device. Forms must not take their first values before that. */
export const useHydrated = (): boolean =>
  useSyncExternalStore(
    (changed) => useAppStore.persist.onFinishHydration(changed),
    () => useAppStore.persist.hasHydrated(),
    () => false,
  );
