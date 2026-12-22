/**
 * Live ball-strike listener for the browser.
 * Mic → high-pass filter (1 kHz, removes voices/rumble) → analyser, polled every 10 ms.
 * Each poll's peak goes into the same StreamingHitDetector the tests cover.
 */
import { StreamingHitDetector } from '@/domain/detection/hits';

export interface LiveAudioHandle {
  stop: () => void;
}

const POLL_MS = 10;

export function listenForStrikes(stream: MediaStream, onStrike: (epochMs: number) => void, onLevel?: (level: number) => void): LiveAudioHandle {
  const Ctx: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx || stream.getAudioTracks().length === 0) return { stop: () => undefined };

  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(stream);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 1000;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(highpass);
  highpass.connect(analyser);

  const buf = new Float32Array(analyser.fftSize);
  const detector = new StreamingHitDetector({ k: 6, minRatio: 5, floor: 0.02 }, POLL_MS / 1000);
  let levelTick = 0;

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i]);
      if (v > peak) peak = v;
    }
    const now = Date.now();
    if (detector.push(now / 1000, peak)) onStrike(now);
    if (onLevel && ++levelTick % 5 === 0) onLevel(Math.min(1, peak * 4));
  }, POLL_MS);

  // Browsers suspend audio contexts created without a gesture; resume best-effort.
  ctx.resume().catch(() => undefined);

  return {
    stop: () => {
      clearInterval(timer);
      source.disconnect();
      ctx.close().catch(() => undefined);
    },
  };
}
