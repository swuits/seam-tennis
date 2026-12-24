/**
 * Puts video back into its match after a crash, a dead battery or a force-quit. Runs when the
 * app opens, when it returns to the foreground, and after a recording screen closes.
 */
import { VideoSegment } from '@/domain/types';
import { isRecording } from '@/lib/video/activeRecordings';
import { pendingOwners, recoverPending } from '@/lib/video/videoStore';
import { useAppStore } from '@/store/useAppStore';

let running: Promise<number> | null = null;

/** Skip the job if another browser tab is recording this match. Phones have no such locks. */
async function unlessLocked(ownerId: string, job: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return job();
  await locks.request(recordingLock(ownerId), { ifAvailable: true }, async (lock) => {
    if (lock) await job();
  });
}

export const recordingLock = (ownerId: string): string => `seam-recording:${ownerId}`;

async function recoverOwner(ownerId: string): Promise<number> {
  const { matches, sessions, addMatchSegment, addSessionSegment } = useAppStore.getState();
  const owner = matches[ownerId] ?? sessions[ownerId];
  // Unknown owner: leave its files alone rather than guess.
  if (!owner || isRecording(ownerId)) return 0;
  const add = (seg: VideoSegment): void => (matches[ownerId] ? addMatchSegment(ownerId, seg) : addSessionSegment(ownerId, seg));
  let found = 0;
  await unlessLocked(ownerId, async () => {
    const segments = await recoverPending(ownerId, owner.video.map((v) => v.index));
    segments.forEach(add);
    found = segments.length;
  });
  return found;
}

async function recoverAll(): Promise<number> {
  let found = 0;
  for (const ownerId of await pendingOwners()) {
    try {
      found += await recoverOwner(ownerId);
    } catch {
      // One damaged recording must not stop the others. Its journal stays for the next try.
    }
  }
  return found;
}

/** Number of parts put back. Safe to call at any time; overlapping calls share one run. */
export function recoverRecordings(): Promise<number> {
  running ??= recoverAll().finally(() => {
    running = null;
  });
  return running;
}
