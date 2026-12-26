/**
 * Native video storage: each recorded segment is moved out of the camera's cache
 * into the app's document directory immediately, so it survives crashes and OS
 * cache purges. Layout: <documents>/videos/<ownerId>/seg-<index>.mp4
 */
import { Directory, File, Paths } from 'expo-file-system';
import { hasMovieIndex, JournalEntry, parseJournal, recordingFor, recoveredSegment } from '@/domain/capture/journal';
import { VideoSegment } from '@/domain/types';

const root = (): Directory => new Directory(Paths.document, 'videos');

const ownerDir = (ownerId: string): Directory => new Directory(root(), ownerId);

export async function saveSegment(ownerId: string, index: number, sourceUri: string): Promise<string> {
  const dir = ownerDir(ownerId);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const ext = sourceUri.toLowerCase().endsWith('.mov') ? 'mov' : 'mp4';
  // Never replace video that is already there, even if the match doesn't know about it.
  const usual = new File(dir, `seg-${index}.${ext}`);
  const target = usual.exists ? new File(dir, `seg-${index}-${Date.now()}.${ext}`) : usual;
  const source = new File(sourceUri);
  // `move` is asynchronous: wait for it, and return where the file now lives. (Returning
  // `source.uri` straight away gave the old camera-cache path, so saved videos looked missing.)
  await source.move(target);
  return target.uri;
}

/**
 * Every place a segment's file could be, best first:
 *  1. the saved path;
 *  2. where Seam keeps it (<documents>/videos/<owner>/seg-<index>.*) — fixes recordings made
 *     before v0.6.1, which saved the camera-cache path even though the file had been moved;
 *  3. the saved path moved onto this install's folders — iOS gives the app a new container
 *     folder on every reinstall or update, so absolute paths go stale.
 */
function candidates(seg: VideoSegment, ownerId?: string): File[] {
  const out: File[] = [];
  const add = (make: () => File) => {
    try {
      out.push(make());
    } catch {
      // Not a valid path on this device; skip it.
    }
  };
  add(() => new File(seg.uri));
  if (ownerId) {
    for (const ext of ['mov', 'mp4']) add(() => new File(ownerDir(ownerId), `seg-${seg.index}.${ext}`));
  }
  const rebase = (marker: string, base: Directory) => {
    const i = seg.uri.indexOf(marker);
    if (i >= 0) add(() => new File(base, ...decodeURIComponent(seg.uri.slice(i + marker.length)).split('/')));
  };
  rebase('/Documents/', Paths.document);
  rebase('/Library/Caches/', Paths.cache);
  return out;
}

function findLocal(seg: VideoSegment, ownerId?: string): File | null {
  for (const f of candidates(seg, ownerId)) {
    try {
      if (f.exists) return f;
    } catch {
      // Unreadable candidate; try the next one.
    }
  }
  return null;
}

/* ------------------------------------------------------------------ Crash recovery */

const journalFile = (ownerId: string, index: number): File => new File(ownerDir(ownerId), `seg-${index}.json`);

/** Note a part before recording it, so it can be found and put back in place after a crash. */
export async function beginSegment(ownerId: string, entry: JournalEntry): Promise<void> {
  const dir = ownerDir(ownerId);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = journalFile(ownerId, entry.index);
  if (!file.exists) file.create();
  await file.write(JSON.stringify(entry));
}

const filesIn = (dir: Directory): File[] => {
  try {
    return dir.exists ? dir.list().filter((f): f is File => f instanceof File) : [];
  } catch {
    return [];
  }
};

/** Matches and sessions that have parts to check. */
export async function pendingOwners(): Promise<string[]> {
  const dir = root();
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((d): d is Directory => d instanceof Directory && filesIn(d).some((f) => /seg-\d+\.json$/.test(f.uri)))
    .map((d) => decodeURIComponent(d.uri.replace(/\/+$/, '').split('/').pop() ?? ''))
    .filter(Boolean);
}

/** Whether the video index was written, i.e. a player can open the file. */
async function isPlayable(file: File): Promise<boolean> {
  const handle = file.open();
  try {
    return await hasMovieIndex(file.size, async (start, length) => {
      handle.offset = start;
      return handle.readBytes(length);
    });
  } finally {
    handle.close();
  }
}

/**
 * Parts that were recorded but never added to their match: the app was closed before the camera
 * finished the file (it is still in the camera's cache), or before the match was saved.
 */
export async function recoverPending(ownerId: string, known: readonly number[]): Promise<VideoSegment[]> {
  const out: VideoSegment[] = [];
  const journals: { file: File; entry: JournalEntry }[] = [];
  for (const file of filesIn(ownerDir(ownerId)).filter((f) => /seg-\d+\.json$/.test(f.uri))) {
    const entry = parseJournal(await file.text().catch(() => ''));
    if (entry) journals.push({ file, entry });
    else file.delete();
  }
  const entries = journals.map((j) => j.entry);
  for (const { file: journal, entry } of journals) {
    // The match has it: done with this entry. Recovered parts keep theirs until this is so.
    if (known.includes(entry.index)) {
      journal.delete();
      continue;
    }
    try {
      const saved = ['mov', 'mp4'].map((ext) => new File(ownerDir(ownerId), `seg-${entry.index}.${ext}`)).find((f) => f.exists);
      const cached = filesIn(new Directory(Paths.cache, 'Camera')).filter((f) => /\.(mov|mp4)$/i.test(f.uri));
      const file = saved ?? recordingFor(entry, entries, cached, (f) => f.creationTime);
      if (!file || file.size === 0 || !(await isPlayable(file))) {
        journal.delete();
        continue;
      }
      const endedAt = file.modificationTime ?? entry.startedAt;
      const uri = saved ? saved.uri : await saveSegment(ownerId, entry.index, file.uri);
      out.push(recoveredSegment(entry, uri, endedAt));
    } catch {
      // This part can't be read or moved right now. Its entry stays, for the next try.
    }
  }
  return out;
}

/** Highest part number with anything on this device, or -1. New parts must go after it. */
export async function lastStoredIndex(ownerId: string): Promise<number> {
  return Math.max(-1, ...filesIn(ownerDir(ownerId)).map((f) => Number(/seg-(\d+)[^/]*$/.exec(f.uri)?.[1] ?? -1)));
}

/** Free space for new video, bytes, or null when the device doesn't say. */
export async function freeBytes(): Promise<number | null> {
  try {
    const free = Paths.availableDiskSpace;
    return typeof free === 'number' && free > 0 ? free : null;
  } catch {
    return null;
  }
}

export async function resolvePlayable(seg: VideoSegment, ownerId?: string): Promise<string | null> {
  if (/^https?:\/\//.test(seg.uri)) return seg.uri;
  return findLocal(seg, ownerId)?.uri ?? null;
}

export async function readSegmentBlob(_seg: VideoSegment): Promise<Blob | null> {
  return null;
}

export async function deleteOwner(ownerId: string): Promise<void> {
  const dir = ownerDir(ownerId);
  if (dir.exists) dir.delete();
}

export function localFileFor(seg: VideoSegment, ownerId?: string): File | null {
  return findLocal(seg, ownerId);
}

/** Size in bytes of a segment's local file, or null when it isn't on this device. */
export async function segmentByteSize(seg: VideoSegment, ownerId?: string): Promise<number | null> {
  const f = findLocal(seg, ownerId);
  return f && typeof f.size === 'number' ? f.size : null;
}

/** Bytes [start, end) of a segment's local file, for chunked uploads. */
export async function readSegmentRange(seg: VideoSegment, ownerId: string | undefined, start: number, end: number): Promise<Uint8Array> {
  const f = findLocal(seg, ownerId);
  if (!f) throw new Error(`Video part ${seg.index + 1} isn't on this device any more.`);
  const handle = f.open();
  try {
    handle.offset = start;
    return await handle.readBytes(end - start);
  } finally {
    handle.close();
  }
}
