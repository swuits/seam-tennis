/**
 * Continuous hands-free voice commands ("my point", "fault", "undo").
 * Uses the platform recogniser (Apple / Google on device, Web Speech API in browsers)
 * and restarts itself when the recogniser stops after silence.
 *
 * The native module is loaded lazily: inside Expo Go (which does not bundle it) voice
 * simply reports "unavailable" instead of crashing the whole app.
 */
import { useEffect, useRef, useState } from 'react';
import type { ExpoSpeechRecognitionNativeEventMap, ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';

export type VoiceStatus = 'off' | 'starting' | 'listening' | 'unavailable' | 'denied' | 'error';

export interface VoiceState {
  status: VoiceStatus;
  lastHeard: string;
}

interface Subscription {
  remove: () => void;
}

interface RecognitionModule {
  start: (options: ExpoSpeechRecognitionOptions) => void;
  abort: () => void;
  isRecognitionAvailable: () => boolean;
  requestPermissionsAsync: () => Promise<{ granted: boolean }>;
  addListener: <K extends keyof ExpoSpeechRecognitionNativeEventMap>(event: K, cb: (e: ExpoSpeechRecognitionNativeEventMap[K]) => void) => Subscription;
}

let cached: RecognitionModule | null | undefined;

/** The recogniser, or null when this runtime does not include it (e.g. Expo Go). */
export function loadRecognizer(): RecognitionModule | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = (require('expo-speech-recognition') as { ExpoSpeechRecognitionModule: RecognitionModule }).ExpoSpeechRecognitionModule;
  } catch {
    cached = null;
  }
  return cached;
}

const CONTEXT_WORDS = ['my point', 'their point', 'not a point', 'fault', 'double fault', 'ace', 'winner', 'unforced', 'undo', 'let', 'score', 'in', 'out'];

export function useVoiceCommands(enabled: boolean, onTranscript: (text: string) => void): VoiceState {
  const [status, setStatus] = useState<VoiceStatus>('off');
  const [lastHeard, setLastHeard] = useState('');
  const enabledRef = useRef(enabled);
  const handlerRef = useRef(onTranscript);
  handlerRef.current = onTranscript;
  enabledRef.current = enabled;

  useEffect(() => {
    const rec = loadRecognizer();
    if (!enabled) {
      setStatus('off');
      try {
        rec?.abort();
      } catch {
        // Not running.
      }
      return;
    }
    if (!rec) {
      setStatus('unavailable');
      return;
    }

    let cancelled = false;
    const start = (): void => {
      try {
        rec.start({ lang: 'en-US', interimResults: false, continuous: true, contextualStrings: CONTEXT_WORDS, addsPunctuation: false });
      } catch {
        setStatus('error');
      }
    };

    const subs: Subscription[] = [
      rec.addListener('start', () => setStatus('listening')),
      rec.addListener('end', () => {
        // Recognisers stop after a long silence; keep listening for the whole match.
        if (enabledRef.current && !cancelled) setTimeout(() => enabledRef.current && !cancelled && start(), 300);
        else setStatus('off');
      }),
      rec.addListener('error', (e) => {
        if (e.error === 'not-allowed') setStatus('denied');
        else if (e.error !== 'no-speech' && e.error !== 'aborted') setStatus('error');
      }),
      rec.addListener('result', (e) => {
        const best = e.results[0]?.transcript ?? '';
        if (!e.isFinal || !best) return;
        setLastHeard(best);
        handlerRef.current(best);
      }),
    ];

    (async () => {
      setStatus('starting');
      try {
        if (!rec.isRecognitionAvailable()) {
          setStatus('unavailable');
          return;
        }
        const perm = await rec.requestPermissionsAsync();
        if (cancelled) return;
        if (!perm.granted) {
          setStatus('denied');
          return;
        }
        start();
      } catch {
        if (!cancelled) setStatus('unavailable');
      }
    })();

    return () => {
      cancelled = true;
      subs.forEach((s) => s.remove());
      try {
        rec.abort();
      } catch {
        // Already stopped.
      }
    };
  }, [enabled]);

  return { status, lastHeard };
}
