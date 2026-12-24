/**
 * What to expect when importing a video: how long the upload and the analysis will take.
 * The analysis rate is measured on an Apple-silicon Mac (see docs/AUTOSCORE-ACCURACY.md).
 */
import { formatClock } from './video';

/**
 * Seconds of video the worker analyses per second of processing. Measured on an Apple M-series
 * Mac: 12 min of full-court footage took 20 min (0.6×). TV broadcasts go faster because the
 * close-ups between points are skipped, and 60 fps video is analysed at every second frame.
 */
export const ANALYSIS_SPEED = 0.6;

export function analysisMinutes(durationSec: number, speed: number = ANALYSIS_SPEED): number {
  return Math.max(1, Math.round(durationSec / speed / 60));
}

const mb = (bytes: number): string => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`);

/** e.g. "1:22:40 · 310 MB · about 80 min to analyse on your Mac". */
export function describeImport(durationSec: number | null, sizeBytes: number | null): string {
  const parts: string[] = [];
  if (durationSec) parts.push(formatClock(durationSec));
  if (sizeBytes) parts.push(mb(sizeBytes));
  if (durationSec) parts.push(`about ${analysisMinutes(durationSec)} min to analyse on your Mac`);
  return parts.join(' · ') || 'Ready to import';
}
