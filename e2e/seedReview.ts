import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Page } from '@playwright/test';

/** The fixture is 2 s long; a match made of three of them. */
export const PART_SEC = 2;

const ball = Array.from({ length: 180 }, (_, i) => [i / 30, 0.3 + 0.4 * Math.abs(Math.sin(i / 12)), 0.3 + 0.4 * Math.abs(Math.cos(i / 17))]);
// Metres from the net to a plausible picture: near baseline wide and low, far one narrow and high.
const courtToNorm = [[0.045, -0.01275, 0.5], [0, 0.0099, 0.42], [0, -0.0255, 1]];

export const VISION = {
  version: 1,
  court: { normToCourt: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], courtToNorm, keypoints: [] },
  ball,
  bounces: [
    { t: 0.85, img: [0.4, 0.5], court: [-2, -5], rallyCall: 'in', marginM: 1.4, speed: { kmh: 162, hitT: 0.5, distanceM: 18 } },
    { t: 4.7, img: [0.6, 0.6], court: [5, 8], rallyCall: 'out', marginM: -0.9, speed: null },
  ],
  hits: [],
  shots: [{ t: 0.5, side: 'near' }, { t: 1.2, side: 'far' }, { t: 4.4, side: 'near' }],
  players: [],
  segments: [{ width: 16, height: 9, offset: 0 }],
  stats: {},
};

export const MATCH = {
  id: 'review-1', kind: 'singles', myName: 'Me', opponentName: 'Alex', firstServer: 'me', status: 'finished',
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
  format: { bestOf: 3, gamesPerSet: 6, noAd: false, tiebreakPoints: 7, finalSet: 'tiebreak', matchTiebreakPoints: 10 },
  points: [
    { id: 'p0', winner: 'me', startT: 0.4, endT: 1.5, outcome: 'winner', rallyLength: 2 },
    { id: 'p1', winner: 'opp', startT: 3.8, endT: 5.4, outcome: 'unforcedError', rallyLength: 1 },
  ],
  comments: [{ id: 'c1', t: 4.2, author: 'Coach', body: 'Early take-back', createdAt: '2026-12-01T12:00:00.000Z' }],
};

/** `padMb` makes each file bigger without changing the video, to pass the upload limit.
 *  Put a match with three video parts (each a copy of `file`) and its analysis on this device. */
export async function seedReview(page: Page, file = path.join(__dirname, 'fixtures', 'two-seconds.mp4'), padMb = 0): Promise<void> {
  const clip = readFileSync(file).toString('base64');
  await page.goto('/');
  await page.evaluate(
    async ({ clip, match, vision, partSec, padMb }) => {
      const bytes = Uint8Array.from(atob(clip), (c) => c.charCodeAt(0));
      const pad = new Uint8Array(padMb * 1024 * 1024); // an MP4 "free" box: players skip it
      if (padMb) {
        new DataView(pad.buffer).setUint32(0, pad.length);
        pad.set([0x66, 0x72, 0x65, 0x65], 4);
      }
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open('seam-video', 1);
        r.onupgradeneeded = () => ['segments', 'chunks'].forEach((s) => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s));
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      const video = [0, 1, 2].map((index) => ({ index, uri: `idb://${match.id}/${index}`, offset: index * partSec, duration: partSec }));
      await new Promise<void>((ok, no) => {
        const t = db.transaction('segments', 'readwrite');
        video.forEach((v) => t.objectStore('segments').put(new Blob([bytes, pad], { type: 'video/mp4' }), v.uri.slice(6)));
        t.oncomplete = () => ok();
        t.onerror = () => no(t.error);
      });
      db.close();
      localStorage.setItem(
        'seam-store-v1',
        JSON.stringify({ version: 1, state: { matches: { [match.id]: { ...match, video } }, vision: { [match.id]: { status: 'done', progress: 1, result: vision } } } }),
      );
    },
    { clip, match: MATCH, vision: VISION, partSec: PART_SEC, padMb },
  );
}
