/**
 * Crash recovery rules. Before each part is recorded the app writes a small journal entry; if
 * the app dies, the entry says which video file belongs where on the match's clock.
 */
import { z } from 'zod';
import { VideoSegment } from '../types';
import { SEGMENT_SECONDS } from '../video';

const schema = z.object({
  index: z.number().int().min(0),
  /** Where the part starts on the recording clock, seconds. */
  offset: z.number(),
  /** Epoch ms when recording was requested. */
  startedAt: z.number(),
});

export type JournalEntry = z.infer<typeof schema>;

export function parseJournal(text: string): JournalEntry | null {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The camera creates its file a moment after recording is requested. */
const CREATED_AFTER_MS = 15_000;
/** Some file systems only keep whole seconds, so a file can look slightly older than its request. */
const ROUNDING_MS = 1000;

/**
 * The leftover camera file that was started for this entry, if any. A file belongs to the last
 * attempt made before it appeared: after a failed start or two, several entries are close together.
 */
export function recordingFor<F>(entry: JournalEntry, all: readonly JournalEntry[], files: readonly F[], createdAt: (f: F) => number | null): F | undefined {
  const starts = all.map((e) => e.startedAt).sort((p, q) => q - p);
  return files.find((file) => {
    const at = createdAt(file);
    if (at === null) return false;
    const owner = starts.find((start) => start <= at) ?? starts.filter((start) => start - at <= ROUNDING_MS).pop();
    return owner === entry.startedAt && at - owner <= CREATED_AFTER_MS;
  });
}

export function recoveredSegment(entry: JournalEntry, uri: string, endedAt: number): VideoSegment {
  const seconds = (endedAt - entry.startedAt) / 1000;
  return {
    index: entry.index,
    uri,
    offset: entry.offset,
    // The last write can be missing or wrong (a file copied later); parts are never longer than this.
    duration: seconds > 0 ? Math.min(seconds, SEGMENT_SECONDS + 1) : undefined,
  };
}

const HEADER_BYTES = 16;

/**
 * True when an MP4/MOV file has its index ("moov"). iPhones write it early and update it every
 * 10 s, so a recording cut short still plays. Android writes it last, so a cut-short file doesn't.
 */
export async function hasMovieIndex(size: number, read: (start: number, length: number) => Promise<Uint8Array>): Promise<boolean> {
  let at = 0;
  while (at + 8 <= size) {
    const head = await read(at, Math.min(HEADER_BYTES, size - at));
    if (head.length < 8) return false;
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const type = String.fromCharCode(...head.subarray(4, 8));
    if (type === 'moov') return true;
    let length = view.getUint32(0);
    if (length === 1 && head.length >= 16) length = view.getUint32(8) * 2 ** 32 + view.getUint32(12);
    // 0 means "to the end of the file"; anything under a header's size is damage.
    if (length < 8) return false;
    at += length;
  }
  return false;
}
