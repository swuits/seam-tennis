/**
 * Continuous hands-free voice commands ("my point", "fault", "undo").
 * Uses the platform recogniser (Apple / Google on device, Web Speech API in browsers)
 * and restarts itself when the recogniser stops after silence.
 */
import { useEffect, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export type VoiceStatus = 'off' | 'starting' | 'listening' | 'unavailable' | 'denied' | 'error';

export interface VoiceState {
  status: VoiceStatus;
  lastHeard: string;
}

const CONTEXT_WORDS = ['my point', 'their point', 'fault', 'double fault', 'ace', 'winner', 'unforced', 'undo', 'let', 'score', 'in', 'out'];

export function useVoiceCommands(enabled: boolean, onTranscript: (text: string) => void): VoiceState {
  const [status, setStatus] = useState<VoiceStatus>('off');
  const [lastHeard, setLastHeard] = useState('');
  const enabledRef = useRef(enabled);
  const handlerRef = useRef(onTranscript);
  handlerRef.current = onTranscript;
  enabledRef.current = enabled;

  const start = (): void => {
    try {
      ExpoSpeechRecognitionModule.start({
        lang: 'en-US',
        interimResults: false,
        continuous: true,
        contextualStrings: CONTEXT_WORDS,
        addsPunctuation: false,
      });
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!enabled) {
      setStatus('off');
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Not running.
      }
      return;
    }
    (async () => {
      setStatus('starting');
      try {
        if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
          setStatus('unavailable');
          return;
        }
        const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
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
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Already stopped.
      }
    };
  }, [enabled]);

  useSpeechRecognitionEvent('start', () => setStatus('listening'));
  useSpeechRecognitionEvent('end', () => {
    // Recognisers stop after a long silence; keep listening for the whole match.
    if (enabledRef.current) setTimeout(() => enabledRef.current && start(), 300);
    else setStatus('off');
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'not-allowed') setStatus('denied');
    else if (e.error === 'no-speech' || e.error === 'aborted') return;
    else setStatus('error');
  });
  useSpeechRecognitionEvent('result', (e) => {
    const best = e.results[0]?.transcript ?? '';
    if (!e.isFinal || !best) return;
    setLastHeard(best);
    handlerRef.current(best);
  });

  return { status, lastHeard };
}
