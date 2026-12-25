/**
 * Rests the screen while a match is being filmed: black if the player chose that, or dimmed when
 * the phone is hot or low on battery. Brightness always comes back: on a touch, when the player is
 * needed, when the app is left, and when the match screen closes.
 */
import * as Brightness from 'expo-brightness';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { planRest, RestInput } from '@/domain/capture/screenRest';

const BRIGHTNESS = { black: 0, dim: 0.08 } as const;

/** Lowers the brightness; the returned function puts it back, even if lowering is still under way. */
function lowerBrightness(level: number): () => void {
  if (Platform.OS === 'web') return () => undefined;
  let done = false;
  let before: number | null = null;
  const work = (async () => {
    const now = await Brightness.getBrightnessAsync();
    if (done || now <= level) return;
    before = now;
    await Brightness.setBrightnessAsync(level);
  })().catch(() => undefined);
  return () => {
    if (done) return;
    done = true;
    void work.then(() => (before === null ? undefined : Brightness.setBrightnessAsync(before))).catch(() => undefined);
  };
}

export interface ScreenRest {
  /** Cover everything in black. */
  black: boolean;
  /** Call on every touch. */
  wake: () => void;
  /** Go black now, without waiting. */
  goBlack: () => void;
}

export function useScreenRest(input: RestInput): ScreenRest {
  const { rest, afterMs } = planRest(input);
  /** Black by the button works even when the automatic option is off. */
  const canGoBlack = input.capturing && !input.needsPlayer;
  const [resting, setResting] = useState<'none' | 'dim' | 'black'>('none');
  const [touches, setTouches] = useState(0);
  const [inFront, setInFront] = useState(true);

  // What is allowed right now wins over what was started earlier.
  const showing = !inFront ? 'none' : resting === 'black' ? (canGoBlack ? 'black' : 'none') : resting === 'dim' && rest === 'dim' ? 'dim' : 'none';

  const wake = useCallback(() => {
    setResting('none');
    setTouches((n) => n + 1);
  }, []);
  const goBlack = useCallback(() => setResting('black'), []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      setInFront(s === 'active' || Platform.OS === 'web');
      if (s === 'active') wake();
    });
    return () => sub.remove();
  }, [wake]);

  // Once the player was needed, don't slip back to black behind their back: start the wait again.
  const blocked = useRef(!canGoBlack);
  useEffect(() => {
    if (!canGoBlack && !blocked.current) wake();
    blocked.current = !canGoBlack;
  }, [canGoBlack, wake]);

  useEffect(() => {
    if (rest === 'none' || showing !== 'none') return;
    const timer = setTimeout(() => setResting(rest), afterMs);
    return () => clearTimeout(timer);
  }, [rest, afterMs, showing, touches]);

  useEffect(() => (showing === 'none' ? undefined : lowerBrightness(BRIGHTNESS[showing])), [showing]);

  return { black: showing === 'black', wake, goBlack };
}
