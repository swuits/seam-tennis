/**
 * Web video storage in IndexedDB.
 *
 * While recording, MediaRecorder hands us a chunk every second and we write it to
 * the `chunks` store straight away. When a segment finishes, its chunks are joined
 * into one Blob in `segments`. A journal entry written before each segment lets
 * `recoverPending` stitch the saved chunks back together after a crash and put them at the
 * right place in the match, so at most ~1 s of video is lost.
 */
import { JournalEntry, parseJournal } from '@/domain/capture/journal';
import { VideoSegment } from '@/domain/types';

const DB = 'seam-video';
const VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('segments')) db.createObjectStore('segments');
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open video storage'));
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Video storage error'));
  });
}

const segKey = (owner: string, index: number): string => `${owner}/${index}`;
/** Journal entries share the `segments` store, so existing databases need no upgrade. */
const JOURNAL = 'journal:';
const journalKey = (owner: string, index: number): string => `${JOURNAL}${segKey(owner, index)}`;
const chunkKey = (owner: string, index: number, n: number): string => `${owner}/${index}/${String(n).padStart(6, '0')}`;

export async function saveChunk(owner: string, index: number, n: number, chunk: Blob): Promise<void> {
  await tx('chunks', 'readwrite', (s) => s.put(chunk, chunkKey(owner, index, n)));
}

async function chunkKeys(prefix: string): Promise<string[]> {
  const keys = await tx<IDBValidKey[]>('chunks', 'readonly', (s) =>
    s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}￿`)),
  );
  return keys.map(String).sort();
}

/**
 * Join a segment's chunks into one playable Blob and drop the chunks, all in one transaction: if the
 * tab dies halfway, either everything happened or nothing did. Chunks that turn up after a join (a
 * dying tab's last write) are added to the end, so what was already saved is never replaced.
 */
export async function finalizeSegment(owner: string, index: number, mimeType: string): Promise<string> {
  const db = await open();
  const key = segKey(owner, index);
  const prefix = `${key}/`;
  const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(['segments', 'chunks'], 'readwrite');
    const segments = t.objectStore('segments');
    const chunks = t.objectStore('chunks');
    const fail = (): void => reject(t.error ?? new Error('Video storage error'));
    t.oncomplete = () => resolve();
    t.onerror = fail;
    t.onabort = fail;
    const saved = segments.get(key) as IDBRequest<Blob | undefined>;
    // Keys are zero-padded, so chunks come back in the order they were recorded.
    const parts = chunks.getAll(range) as IDBRequest<Blob[]>;
    parts.onsuccess = () => {
      if (parts.result.length === 0) return;
      segments.put(new Blob([...(saved.result ? [saved.result] : []), ...parts.result], { type: mimeType }), key);
      chunks.delete(range);
    };
  });
  return `idb://${key}`;
}

async function journalKeys(prefix: string): Promise<string[]> {
  const keys = await tx<IDBValidKey[]>('segments', 'readonly', (s) => s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}￿`)));
  return keys.map(String);
}

/** Note a segment before recording it, so it can be put back in place after a crash. */
export async function beginSegment(owner: string, entry: JournalEntry): Promise<void> {
  await tx('segments', 'readwrite', (s) => s.put(JSON.stringify(entry) as unknown as Blob, journalKey(owner, entry.index)));
}

/** Matches and sessions that have segments to check. */
export async function pendingOwners(): Promise<string[]> {
  const keys = await journalKeys(JOURNAL);
  return [...new Set(keys.map((k) => k.slice(JOURNAL.length, k.lastIndexOf('/'))))];
}

/** Segments that were recorded but never added to their match (the tab closed or crashed). */
export async function recoverPending(owner: string, known: readonly number[]): Promise<VideoSegment[]> {
  const out: VideoSegment[] = [];
  for (const key of await journalKeys(`${JOURNAL}${owner}/`)) {
    const entry = parseJournal(String(await tx<unknown>('segments', 'readonly', (s) => s.get(key))));
    const forget = () => tx('segments', 'readwrite', (s) => s.delete(key));
    // The match has it: done with this entry. Recovered segments keep theirs until this is so.
    if (!entry || known.includes(entry.index)) {
      await forget();
      continue;
    }
    try {
      const uri = `idb://${segKey(owner, entry.index)}`;
      const chunks = await chunkKeys(`${owner}/${entry.index}/`);
      const first = chunks[0] ? await tx<Blob>('chunks', 'readonly', (s) => s.get(chunks[0])) : null;
      if (first) {
        const alreadyJoined = Boolean((await readSegmentBlob({ index: entry.index, uri, offset: 0 }))?.size);
        await finalizeSegment(owner, entry.index, first.type || 'video/webm');
        // One chunk per second. Unknown when some had been joined before.
        out.push({ index: entry.index, uri, offset: entry.offset, ...(alreadyJoined ? {} : { duration: chunks.length }) });
      } else if ((await readSegmentBlob({ index: entry.index, uri, offset: 0 }))?.size) {
        out.push({ index: entry.index, uri, offset: entry.offset });
      } else {
        await forget();
      }
    } catch {
      // This segment can't be read or joined right now. Its entry stays, for the next try.
    }
  }
  return out;
}

/** Highest segment number with anything stored, or -1. New segments must go after it. */
export async function lastStoredIndex(owner: string): Promise<number> {
  const prefix = `${owner}/`;
  const segments = await journalKeys(prefix);
  const journals = (await journalKeys(`${JOURNAL}${prefix}`)).map((k) => k.slice(JOURNAL.length));
  const numbers = [...segments, ...journals, ...(await chunkKeys(prefix))].map((k) => Number(k.slice(prefix.length).split('/')[0]));
  return numbers.reduce((max, n) => (Number.isFinite(n) ? Math.max(max, n) : max), -1);
}

/** Free space for new video, bytes, or null when the browser doesn't say. */
export async function freeBytes(): Promise<number | null> {
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  return estimate?.quota ? Math.max(0, estimate.quota - (estimate.usage ?? 0)) : null;
}

export async function saveSegment(owner: string, index: number, sourceUri: string): Promise<string> {
  // On web the recorder writes chunks itself; a blob: URL can also be imported directly.
  if (sourceUri.startsWith('idb://')) return sourceUri;
  const blob = await (await fetch(sourceUri)).blob();
  await tx('segments', 'readwrite', (s) => s.put(blob, segKey(owner, index)));
  return `idb://${segKey(owner, index)}`;
}

const urlCache = new Map<string, string>();

export async function readSegmentBlob(seg: VideoSegment): Promise<Blob | null> {
  if (!seg.uri.startsWith('idb://')) return null;
  const blob = await tx<Blob | undefined>('segments', 'readonly', (s) => s.get(seg.uri.slice(6)));
  return blob ?? null;
}

export async function resolvePlayable(seg: VideoSegment): Promise<string | null> {
  if (!seg.uri.startsWith('idb://')) return seg.uri || null;
  const cached = urlCache.get(seg.uri);
  if (cached) return cached;
  const blob = await readSegmentBlob(seg);
  if (!blob || blob.size === 0) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(seg.uri, url);
  return url;
}

export async function deleteOwner(owner: string): Promise<void> {
  const prefix = `${owner}/`;
  const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
  await tx('segments', 'readwrite', (s) => s.delete(range));
  await tx('segments', 'readwrite', (s) => s.delete(IDBKeyRange.bound(`${JOURNAL}${prefix}`, `${JOURNAL}${prefix}￿`)));
  await tx('chunks', 'readwrite', (s) => s.delete(range));
}

export function localFileFor(_seg?: VideoSegment, _ownerId?: string): null {
  return null;
}

export async function segmentByteSize(seg: VideoSegment): Promise<number | null> {
  const blob = await readSegmentBlob(seg);
  return blob ? blob.size : null;
}

export async function readSegmentRange(seg: VideoSegment, _ownerId: string | undefined, start: number, end: number): Promise<Blob> {
  const blob = await readSegmentBlob(seg);
  if (!blob) throw new Error(`Video part ${seg.index + 1} isn't on this device any more.`);
  return blob.slice(start, end);
}
