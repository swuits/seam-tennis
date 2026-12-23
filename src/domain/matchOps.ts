/**
 * Immutable match operations. The store calls these; they never mutate input.
 */
import { replay } from './scoring';
import { DEFAULT_FORMAT, Match, MatchFormat, Point, Side, VideoSegment, Comment } from './types';

export interface NewMatchInput {
  id: string;
  myName: string;
  opponentName: string;
  opponentId?: string;
  format?: MatchFormat;
  firstServer?: Side;
  kind?: Match['kind'];
  location?: string;
  surface?: Match['surface'];
  now?: string;
}

export function createMatch(input: NewMatchInput): Match {
  const now = input.now ?? new Date().toISOString();
  return {
    id: input.id,
    kind: input.kind ?? 'singles',
    myName: input.myName.trim() || 'Me',
    opponentName: input.opponentName.trim() || 'Opponent',
    opponentId: input.opponentId,
    format: input.format ?? DEFAULT_FORMAT,
    firstServer: input.firstServer ?? 'me',
    points: [],
    status: 'live',
    createdAt: now,
    updatedAt: now,
    location: input.location,
    surface: input.surface,
    video: [],
    comments: [],
  };
}

const touch = (m: Match, patch: Partial<Match>, now = new Date().toISOString()): Match => {
  const next = { ...m, ...patch, updatedAt: now };
  const winner = replay(next.format, next.firstServer, next.points).state.winner;
  // A finished match goes back to live if a point edit removes the winner.
  const status = winner ? 'finished' : next.status === 'finished' ? 'live' : next.status;
  return { ...next, status };
};

export function addPoint(m: Match, point: Point): Match {
  if (replay(m.format, m.firstServer, m.points).state.winner) return m;
  return touch(m, { points: [...m.points, point] });
}

export function updatePoint(m: Match, id: string, patch: Partial<Omit<Point, 'id'>>): Match {
  if (!m.points.some((p) => p.id === id)) return m;
  return touch(m, { points: m.points.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
}

export function removePoint(m: Match, id: string): Match {
  if (!m.points.some((p) => p.id === id)) return m;
  return touch(m, { points: m.points.filter((p) => p.id !== id) });
}

/** Replace the whole point list (e.g. with a score generated from video). */
export function replacePoints(m: Match, points: readonly Point[]): Match {
  return touch(m, { points: [...points] });
}

export function insertPointAfter(m: Match, afterId: string | null, point: Point): Match {
  const idx = afterId === null ? -1 : m.points.findIndex((p) => p.id === afterId);
  if (afterId !== null && idx === -1) return m;
  const points = [...m.points.slice(0, idx + 1), point, ...m.points.slice(idx + 1)];
  return touch(m, { points });
}

export function undoLastPoint(m: Match): Match {
  if (m.points.length === 0) return m;
  return touch(m, { points: m.points.slice(0, -1) });
}

export function setStatus(m: Match, status: Match['status']): Match {
  return { ...m, status, updatedAt: new Date().toISOString() };
}

export function updateDetails(m: Match, patch: Partial<Pick<Match, 'opponentName' | 'myName' | 'location' | 'surface' | 'format' | 'firstServer'>>): Match {
  return touch(m, patch);
}

export function addSegment(m: Match, seg: VideoSegment): Match {
  const others = m.video.filter((v) => v.index !== seg.index);
  return { ...m, video: [...others, seg].sort((a, b) => a.index - b.index), updatedAt: new Date().toISOString() };
}

export function mergeComments(m: Match, incoming: readonly Comment[]): Match {
  const byId = new Map(m.comments.map((c) => [c.id, c]));
  incoming.forEach((c) => byId.set(c.id, c));
  const comments = [...byId.values()].sort((a, b) => a.t - b.t);
  return { ...m, comments };
}

/** How far before / after a tap a detected rally may end and still belong to it. */
const ALIGN_BEFORE_SEC = 25;
const ALIGN_AFTER_SEC = 3;

interface Detected {
  startT: number;
  endT: number;
  rallyEstimate?: number;
}

/**
 * Snap points to rallies found in the audio.
 * - Points scored by tap while recording have an estimated time: each snaps to the
 *   nearest unused rally that ended shortly before the tap.
 * - Points with no time at all are filled in order from the remaining rallies.
 * - Points already placed by the live detector are left alone.
 */
export function applyDetectedTimes(m: Match, detected: readonly Detected[]): Match {
  const sorted = [...detected].sort((a, b) => a.endT - b.endT);
  const used = new Set<number>();
  const take = (i: number, p: Point): Point => {
    used.add(i);
    const d = sorted[i];
    return { ...p, startT: d.startT, endT: d.endT, autoDetected: true, rallyLength: p.rallyLength ?? d.rallyEstimate };
  };

  const aligned = m.points.map((p) => {
    if (p.autoDetected || p.endT === undefined) return p;
    const tap = p.endT;
    let best = -1;
    sorted.forEach((d, i) => {
      if (used.has(i) || d.endT < tap - ALIGN_BEFORE_SEC || d.endT > tap + ALIGN_AFTER_SEC) return;
      if (best === -1 || Math.abs(d.endT - tap) < Math.abs(sorted[best].endT - tap)) best = i;
    });
    return best === -1 ? p : take(best, p);
  });

  let k = 0;
  const filled = aligned.map((p) => {
    if (p.endT !== undefined) return p;
    while (k < sorted.length && used.has(k)) k++;
    return k < sorted.length ? take(k++, p) : p;
  });
  return touch(m, { points: filled });
}
