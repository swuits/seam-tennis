/** Cloud video budget: what fits, and what can be cleaned up when it doesn't. */

/** Phone recordings: 720p video at 2.5 Mbps plus sound (see components/recorder/Recorder.tsx). */
export const RECORDING_BYTES_PER_MINUTE = ((2_500_000 + 128_000) / 8) * 60;

export const minutesOfVideo = (bytes: number): number => Math.max(0, Math.floor(bytes / RECORDING_BYTES_PER_MINUTE));

export function formatBytes(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(0, Math.round(bytes / 1000))} KB`;
  if (bytes < 1_000_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
}

export interface CloudItem {
  ownerId: string;
  bytes: number;
  /** When it was played: older goes first. */
  playedAt: string;
  /** You asked for this backup, or a share link shows it. */
  wanted: boolean;
  /** Every part is on this device, checked just now. */
  safeOnDevice: boolean;
}

/**
 * Which cloud copies to remove so that `needed` bytes fit. Only copies nobody asked for, and only
 * when this device holds the whole video: cleaning up can never destroy the last copy.
 */
export function planCleanup(items: readonly CloudItem[], needed: number): { remove: string[]; enough: boolean } {
  let freed = 0;
  const remove: string[] = [];
  const spare = items.filter((i) => !i.wanted && i.safeOnDevice && i.bytes > 0).sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  for (const i of spare) {
    if (freed >= needed) break;
    remove.push(i.ownerId);
    freed += i.bytes;
  }
  return { remove, enough: freed >= needed };
}

/** Wait before retry number `attempt` (0-based): 2 s, 4 s, 8 s … up to `max`. */
export const backoffMs = (attempt: number, max = 60_000): number => Math.min(max, 2000 * 2 ** Math.min(attempt, 20));
