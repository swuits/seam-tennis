/**
 * Which matches are being recorded right now. Lets a screen wait for the last part to be saved
 * before it closes, and keeps crash recovery away from files that are still being written.
 */
type Flush = () => Promise<void>;

const active = new Map<string, Flush>();
const lastIndex = new Map<string, number>();

/** Remember a part number as soon as it is used, before its video reaches the match. */
export const noteIndex = (ownerId: string, index: number): void => {
  lastIndex.set(ownerId, Math.max(index, lastIndex.get(ownerId) ?? -1));
};

/** First part number that can't overwrite earlier video, including parts still being saved. */
export const freeIndex = (ownerId: string, next: number): number => Math.max(next, (lastIndex.get(ownerId) ?? -1) + 1);

/** Longest a screen waits. Saving takes well under a second; this only caps a stuck camera. */
export const FLUSH_TIMEOUT_MS = 8000;

export function registerRecording(ownerId: string, flush: Flush): () => void {
  active.set(ownerId, flush);
  return () => {
    if (active.get(ownerId) === flush) active.delete(ownerId);
  };
}

export const isRecording = (ownerId: string): boolean => active.has(ownerId);

/** Stop recording and wait until everything is saved. False if it took too long. */
export async function flushRecording(ownerId: string): Promise<boolean> {
  const flush = active.get(ownerId);
  if (!flush) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), FLUSH_TIMEOUT_MS);
  });
  try {
    return await Promise.race([flush().then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
