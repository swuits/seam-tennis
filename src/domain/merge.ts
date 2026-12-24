/**
 * Merging two versions of the same record after two devices changed it at once.
 *
 * A match's score comes from replaying its points in order, so interleaving two point lists would
 * invent a score nobody saw. The newest version's points win as a whole, and the caller keeps the
 * other version if it held work the winner lacks (`losesWork`). Everything that can be combined
 * safely (video parts, coach notes, share link) is combined field by field.
 */
import { Comment, Match, Opponent, PracticeSession, VideoSegment } from './types';

const uniq = (xs: string[]): string[] => [...new Set(xs)].sort();

/** Order-insensitive equality for plain JSON (Postgres jsonb doesn't keep key order). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => (x[k] === undefined && y[k] === undefined) || sameJson(x[k], y[k]));
}

function mergeSegment(local: VideoSegment, remote: VideoSegment): VideoSegment {
  const a = local.cloudAt ?? '';
  const b = remote.cloudAt ?? '';
  const cloud = a === b ? (local.remotePath ? local : remote) : a > b ? local : remote;
  const { remotePath: _p, cloudAt: _c, ...rest } = remote;
  return {
    ...rest,
    ...local, // the local uri is the one that plays on this device
    duration: local.duration ?? remote.duration,
    remotePath: cloud.remotePath,
    cloudAt: cloud.cloudAt,
  };
}

/** Every recorded part from either side: a part is never dropped by a merge. */
export function mergeVideo(local: readonly VideoSegment[], remote: readonly VideoSegment[]): VideoSegment[] {
  const byIndex = new Map(remote.map((s) => [s.index, s]));
  local.forEach((s) => {
    const other = byIndex.get(s.index);
    byIndex.set(s.index, other ? mergeSegment(s, other) : s);
  });
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

function mergeNotes(a: readonly Comment[], b: readonly Comment[]): Comment[] {
  const byId = new Map(a.map((c) => [c.id, c]));
  b.forEach((c) => byId.set(c.id, c));
  return [...byId.values()].sort((x, y) => x.t - y.t || x.id.localeCompare(y.id));
}

const laterOf = <T extends { updatedAt: string }>(local: T, remote: T): [T, T] => (local.updatedAt > remote.updatedAt ? [local, remote] : [remote, local]);

export function mergeMatch(local: Match, remote: Match): Match {
  const [win, lose] = laterOf(local, remote);
  const revoked = uniq([...(local.revokedTokens ?? []), ...(remote.revokedTokens ?? [])]);
  const token = [win.shareToken, lose.shareToken].find((t) => t && !revoked.includes(t));
  return {
    ...win,
    video: mergeVideo(local.video ?? [], remote.video ?? []),
    comments: mergeNotes(remote.comments ?? [], local.comments ?? []),
    shareToken: token,
    revokedTokens: revoked.length ? revoked : undefined,
    cloudCopy: win.cloudCopy === 'keep' || lose.cloudCopy === 'keep' ? 'keep' : (win.cloudCopy ?? lose.cloudCopy),
    conditions: win.conditions ?? lose.conditions,
    clockStartMs: win.clockStartMs ?? lose.clockStartMs,
  };
}

export function mergeSession(local: PracticeSession, remote: PracticeSession): PracticeSession {
  const [win, lose] = laterOf(local, remote);
  return {
    ...win,
    video: mergeVideo(local.video ?? [], remote.video ?? []),
    notes: win.notes ?? lose.notes,
    endedAt: win.endedAt ?? lose.endedAt,
    cloudCopy: win.cloudCopy === 'keep' || lose.cloudCopy === 'keep' ? 'keep' : (win.cloudCopy ?? lose.cloudCopy),
  };
}

export function mergeOpponent(local: Opponent, remote: Opponent): Opponent {
  return (local.updatedAt ?? '') > (remote.updatedAt ?? '') ? local : remote;
}

/** Does `loser` hold scoring work that `winner` doesn't? If so it's worth keeping a copy. */
export function losesWork(loser: Match | PracticeSession, winner: Match | PracticeSession): boolean {
  if ('points' in loser && 'points' in winner) {
    const kept = new Map(winner.points.map((p) => [p.id, p]));
    return loser.points.some((p) => !sameJson(kept.get(p.id), p));
  }
  if ('drills' in loser && 'drills' in winner) {
    const kept = new Map(winner.drills.map((d) => [d.id, d]));
    return loser.drills.some((d) => {
      const k = kept.get(d.id);
      if (!k) return d.attempts.length > 0;
      return d.attempts.length > k.attempts.length || !sameJson(k.attempts.slice(0, d.attempts.length), d.attempts);
    });
  }
  return false;
}

/**
 * Two devices that both met "Alex" offline each created an "Alex", which would split the
 * head-to-head record. Every device picks the same survivor (oldest, then smallest id).
 * Returns duplicate id → surviving id.
 */
export function duplicateOpponents(opponents: readonly Opponent[]): Record<string, string> {
  const groups = new Map<string, Opponent[]>();
  opponents.forEach((o) => {
    const key = o.name.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), o]);
  });
  const out: Record<string, string> = {};
  groups.forEach((list) => {
    const [keep, ...rest] = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    rest.forEach((o) => {
      out[o.id] = keep.id;
    });
  });
  return out;
}
