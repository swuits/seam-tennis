/**
 * Web video storage in IndexedDB.
 *
 * While recording, MediaRecorder hands us a chunk every second and we write it to
 * the `chunks` store straight away. When a segment finishes, its chunks are joined
 * into one Blob in `segments`. If the tab crashes mid-segment, `recoverPending`
 * stitches the saved chunks back together, so at most ~1 s of video is lost.
 */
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

/** Join a segment's chunks into one playable Blob and drop the chunks. */
export async function finalizeSegment(owner: string, index: number, mimeType: string): Promise<string> {
  const keys = await chunkKeys(`${owner}/${index}/`);
  const parts = await Promise.all(keys.map((k) => tx<Blob>('chunks', 'readonly', (s) => s.get(k))));
  const blob = new Blob(parts.filter(Boolean), { type: mimeType });
  await tx('segments', 'readwrite', (s) => s.put(blob, segKey(owner, index)));
  await Promise.all(keys.map((k) => tx('chunks', 'readwrite', (s) => s.delete(k))));
  return `idb://${segKey(owner, index)}`;
}

/** Segments whose chunks exist but were never finalized (e.g. the tab crashed). */
export async function recoverPending(owner: string): Promise<{ index: number; uri: string }[]> {
  const keys = await chunkKeys(`${owner}/`);
  const indexes = [...new Set(keys.map((k) => Number(k.split('/')[1])))].filter((n) => Number.isFinite(n));
  const out: { index: number; uri: string }[] = [];
  for (const index of indexes) {
    out.push({ index, uri: await finalizeSegment(owner, index, 'video/webm') });
  }
  return out;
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
