/**
 * Dims the screen after a while without a touch, when the phone is hot or short of battery.
 * Any touch brings it straight back, and leaving the screen always restores it.
 */
import * as Brightness from 'expo-brightness';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

const IDLE_MS = 40_000;
const DIM_LEVEL = 0.08;

export function useDimWhenIdle(enabled: boolean): () => void {
  const before = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const restore = useCallback(() => {
    if (before.current === null) return;
    Brightness.setBrightnessAsync(before.current).catch(() => undefined);
    before.current = null;
  }, []);

  /** Call on every touch, and when something needs the player's attention. */
  const wake = useCallback(() => {
    clearTimeout(timer.current);
    restore();
    if (!enabled || Platform.OS === 'web') return;
    timer.current = setTimeout(async () => {
      try {
        const level = await Brightness.getBrightnessAsync();
        if (level <= DIM_LEVEL) return;
        before.current = level;
        await Brightness.setBrightnessAsync(DIM_LEVEL);
      } catch {
        before.current = null;
      }
    }, IDLE_MS);
  }, [enabled, restore]);

  useEffect(() => {
    wake();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? wake() : restore()));
    return () => {
      sub.remove();
      clearTimeout(timer.current);
      restore();
    };
  }, [wake, restore]);

  return wake;
}
