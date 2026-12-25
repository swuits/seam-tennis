/**
 * Two-way sync between the local store and Supabase.
 *
 * Ordering comes from revisions stamped by the server, never from device clocks:
 *   1. pull every row with a revision above this device's cursor and merge it;
 *   2. push records that changed here. The server only accepts a change made on top of its current
 *      revision; otherwise it returns its copy, which is merged and pushed again.
 * Progress is saved page by page, so an interrupted sync continues where it stopped.
 * Video files are uploaded separately (lib/cloud/videoCloud).
 */
import { z } from 'zod';
import { sameJson } from '@/domain/merge';
import { mergeComments } from '@/domain/matchOps';
import { parsePlayer } from '@/domain/player';
import { Comment, Goals, Match, PracticeSession } from '@/domain/types';
import { bagOf, RecordKind, recordStamp, RemoteRecord, SyncedRecord, useAppStore } from '@/store/useAppStore';
import { create } from 'zustand';
import { requireSupabase } from './supabase';

const TABLES = { match: 'matches', session: 'practice_sessions', opponent: 'opponents' } as const;
const KINDS: RecordKind[] = ['match', 'session', 'opponent'];
const LABELS: Record<RecordKind, string> = { match: 'matches', session: 'practice sessions', opponent: 'opponents' };

const PULL_PAGE = 100;
const PUSH_ROWS = 25;
const PUSH_BYTES = 1_000_000;
/** Pull/merge/push rounds before leaving the rest for the next sync. */
const MAX_ROUNDS = 4;
const COMMENT_BATCH = 100;

// Minimal shape checks: never trust what comes back over the network.
const matchShape = z.object({ id: z.string(), points: z.array(z.object({ id: z.string(), winner: z.enum(['me', 'opp']) }).passthrough()), format: z.object({}).passthrough(), updatedAt: z.string() }).passthrough();
const sessionShape = z.object({ id: z.string(), drills: z.array(z.object({}).passthrough()), updatedAt: z.string() }).passthrough();
const opponentShape = z.object({ id: z.string(), name: z.string() }).passthrough();
const goalsShape = z.object({ weeklyMinutes: z.number(), firstServePct: z.number(), weeklyMatches: z.number() });
const profileShape = z.object({ profile: z.unknown(), myName: z.string(), updatedAt: z.string() });
const SHAPES: Record<RecordKind, z.ZodType> = { match: matchShape, session: sessionShape, opponent: opponentShape };
const rowShape = z.object({ id: z.string(), rev: z.number(), deleted: z.boolean(), data: z.unknown() });
const pushReply = z.object({
  before: z.number(),
  results: z.array(z.object({ id: z.string(), status: z.enum(['applied', 'conflict', 'rejected']), rev: z.number().optional(), data: z.unknown().optional(), deleted: z.boolean().optional(), reason: z.string().optional() })),
});
const commentShape = z.object({ id: z.string(), t: z.number(), author: z.string(), body: z.string(), created_at: z.string(), match_id: z.string() });

export interface SyncResult {
  pushed: number;
  pulled: number;
  /** Records the server refused; everything else was still saved. */
  rejected: number;
  at: string;
}

interface DbError {
  message: string;
  code?: string;
}

/** The app is newer than the database (migration not applied yet). */
const OUTDATED = new Set(['PGRST202', 'PGRST204', '42703', '42883']);
export const SERVER_OUTDATED = 'Cloud sync is paused until the server is updated. Everything is still saved on this device.';

function check(error: DbError | null, doing: string): void {
  if (!error) return;
  if (error.code && OUTDATED.has(error.code)) throw new Error(SERVER_OUTDATED);
  throw new Error(`Could not ${doing}: ${error.message}`);
}

function toRemote(kind: RecordKind, raw: { id: string; rev: number; deleted: boolean; data?: unknown }): RemoteRecord {
  const parsed = raw.deleted ? null : SHAPES[kind].safeParse(raw.data);
  return { id: raw.id, rev: raw.rev, deleted: raw.deleted, record: parsed?.success ? (parsed.data as RemoteRecord['record']) : undefined };
}

/** Stops a sync from writing one account's records into another after a sign-out or account switch. */
function assertAccount(uid: string): void {
  if (useAppStore.getState().sync.accountId !== uid) throw new Error('The account changed during sync.');
}

async function pull(kind: RecordKind, uid: string): Promise<number> {
  let count = 0;
  for (;;) {
    const cursor = useAppStore.getState().sync.cursors[kind];
    const { data, error } = await requireSupabase().from(TABLES[kind]).select('id,data,deleted,rev').gt('rev', cursor).order('rev', { ascending: true }).limit(PULL_PAGE);
    check(error, `load ${LABELS[kind]}`);
    const rows = z.array(rowShape).parse(data ?? []);
    if (rows.length === 0) return count;
    assertAccount(uid);
    useAppStore.getState().mergeRemote(kind, rows.map((r) => toRemote(kind, r)), rows[rows.length - 1].rev);
    count += rows.length;
    if (rows.length < PULL_PAGE) return count;
  }
}

interface Outgoing {
  id: string;
  stamp: string;
  row: { id: string; data: unknown; deleted: boolean; updated_at: string; base_rev: number | null; share_token: string | null };
}

/** Versions the server refused since the app started; retried after an edit or a restart. */
const refused = new Set<string>();
const refusalKey = (id: string, stamp: string): string => `${id}@${stamp}`;

function outgoing(kind: RecordKind): Outgoing[] {
  const s = useAppStore.getState();
  const changed = Object.values(bagOf(s, kind))
    .filter((r) => s.sync.records[r.id]?.stamp !== recordStamp(r))
    .map((r) => {
      const stamp = recordStamp(r);
      return { id: r.id, stamp, row: { id: r.id, data: r, deleted: false, updated_at: stamp, base_rev: s.sync.records[r.id]?.rev ?? null, share_token: (kind === 'match' && (r as Match).shareToken) || null } };
    });
  const deletes = s.tombstones
    .filter((t) => t.kind === kind)
    .map((t) => ({ id: t.id, stamp: '', row: { id: t.id, data: {}, deleted: true, updated_at: new Date().toISOString(), base_rev: s.sync.records[t.id]?.rev ?? null, share_token: null } }));
  return [...changed, ...deletes].filter((o) => !refused.has(refusalKey(o.id, o.stamp)));
}

/** Split into requests small enough to get through on a bad connection. */
function batches(items: Outgoing[]): Outgoing[][] {
  const out: Outgoing[][] = [];
  let bytes = Infinity;
  items.forEach((item) => {
    const size = JSON.stringify(item.row).length;
    const last = out[out.length - 1];
    if (!last || last.length >= PUSH_ROWS || bytes + size > PUSH_BYTES) {
      out.push([item]);
      bytes = size;
    } else {
      last.push(item);
      bytes += size;
    }
  });
  return out;
}

const track = (id: string, patch: Partial<SyncedRecord>): void =>
  useAppStore.getState().setSync((s) => ({ ...s, records: { ...s.records, [id]: { ...(s.records[id] ?? { rev: null, stamp: '' }), ...patch } } }));

/** Deletes of things that never reached the cloud need no upload. */
function dropLocalOnlyDeletes(): void {
  const s = useAppStore.getState();
  const done = s.tombstones.filter((t) => {
    const known = s.sync.records[t.id];
    return !known || (known.rev === null && !known.sending);
  });
  if (done.length) s.clearTombstones(done.map((t) => t.id));
}

/** Returns how many records were saved and whether some conflicted (and need another round). */
async function push(kind: RecordKind, uid: string): Promise<{ saved: number; conflicts: number }> {
  let saved = 0;
  let conflicts = 0;
  for (const batch of batches(outgoing(kind))) {
    assertAccount(uid);
    batch.forEach((o) => track(o.id, { sending: o.stamp }));
    const { data, error } = await requireSupabase().rpc('sync_push', { p_table: TABLES[kind], p_rows: batch.map((o) => o.row) });
    check(error, `save ${LABELS[kind]}`);
    const reply = pushReply.parse(data);
    assertAccount(uid);
    const sent = new Map(batch.map((o) => [o.id, o]));
    const clashes: RemoteRecord[] = [];
    let newest = 0;
    reply.results.forEach((r) => {
      const o = sent.get(r.id);
      if (!o) return;
      if (r.status === 'applied') {
        saved++;
        newest = Math.max(newest, r.rev as number);
        track(r.id, { rev: r.rev, stamp: o.stamp, sending: undefined, rejected: undefined });
        if (o.row.deleted) useAppStore.getState().clearTombstones([r.id]);
      } else if (r.status === 'conflict') {
        conflicts++;
        clashes.push(toRemote(kind, { id: r.id, rev: r.rev as number, deleted: Boolean(r.deleted), data: r.data }));
      } else {
        refused.add(refusalKey(o.id, o.stamp));
        track(r.id, { sending: undefined, rejected: { stamp: o.stamp, reason: r.reason ?? 'unknown reason' } });
      }
    });
    if (clashes.length) useAppStore.getState().mergeRemote(kind, clashes);
    // Nothing from another device came in between: skip downloading what was just uploaded.
    if (newest && reply.before <= useAppStore.getState().sync.cursors[kind]) useAppStore.getState().mergeRemote(kind, [], newest);
  }
  return { saved, conflicts };
}

/** Goals, name and player profile: one small document, newest version wins. */
async function syncProfile(uid: string): Promise<void> {
  const sb = requireSupabase();
  for (let round = 0; round < 2; round++) {
    const { data, error } = await sb.from('profiles').select('goals,player,rev').eq('id', uid).maybeSingle();
    check(error, 'load your profile');
    const row = data as { goals: unknown; player: unknown; rev: number } | null;
    const remote = profileShape.safeParse(row?.player);
    const s = useAppStore.getState();
    assertAccount(uid);
    if (remote.success && remote.data.updatedAt > s.profileUpdatedAt) {
      const goals = goalsShape.safeParse(row?.goals);
      s.applyRemoteProfile({ goals: goals.success ? (goals.data as Goals) : undefined, player: parsePlayer(remote.data.profile), myName: remote.data.myName, updatedAt: remote.data.updatedAt });
      return;
    }
    if (!s.profileUpdatedAt || (remote.success && remote.data.updatedAt === s.profileUpdatedAt)) return;
    const values = { goals: s.goals, player: { profile: s.player, myName: s.settings.myName, updatedAt: s.profileUpdatedAt }, updated_at: new Date().toISOString() };
    const res = row ? await sb.from('profiles').update(values).eq('id', uid).eq('rev', row.rev).select('rev') : await sb.from('profiles').insert({ id: uid, ...values }).select('rev');
    check(res.error, 'save your profile');
    if ((res.data ?? []).length) return; // otherwise another device saved in between: look again
  }
}

async function pullComments(matchIds: string[]): Promise<Record<string, Comment[]>> {
  if (matchIds.length === 0) return {};
  const sb = requireSupabase();
  const { data, error } = await sb.from('match_comments').select('id,t,author,body,created_at,match_id').in('match_id', matchIds);
  if (error) throw new Error(`Could not load comments: ${error.message}`);
  return (data ?? []).reduce<Record<string, Comment[]>>((acc, raw) => {
    const c = commentShape.safeParse(raw);
    if (!c.success) return acc;
    const list = acc[c.data.match_id] ?? [];
    return { ...acc, [c.data.match_id]: [...list, { id: c.data.id, t: c.data.t, author: c.data.author, body: c.data.body, createdAt: c.data.created_at }] };
  }, {});
}

/** Coach notes arrive through share links, so they're refreshed for every shared match. */
async function refreshComments(): Promise<void> {
  const shared = Object.values(useAppStore.getState().matches).filter((x) => x.shareToken);
  for (let i = 0; i < shared.length; i += COMMENT_BATCH) {
    const comments = await pullComments(shared.slice(i, i + COMMENT_BATCH).map((x) => x.id));
    Object.entries(comments).forEach(([id, list]) => {
      const match = useAppStore.getState().matches[id];
      // Only touch the match when there is something new, or it would be re-rendered and re-saved every minute.
      if (match && !sameJson(mergeComments(match, list).comments, match.comments)) useAppStore.getState().mutateMatch(id, (m) => mergeComments(m, list));
    });
  }
}

let purgedFor: string | null = null;

async function run(): Promise<SyncResult> {
  if (!useAppStore.persist.hasHydrated()) throw new Error('Still opening your saved matches. Try again in a moment.');
  const { data } = await requireSupabase().auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) throw new Error('Sign in to sync.');
  await useAppStore.getState().switchAccount(uid);

  const at = new Date().toISOString();
  let pushed = 0;
  let pulled = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    // Opponents last, so duplicates are folded once every match that mentions them is here.
    for (const kind of KINDS) pulled += await pull(kind, uid);
    dropLocalOnlyDeletes();
    let conflicts = 0;
    for (const kind of KINDS) {
      const r = await push(kind, uid);
      pushed += r.saved;
      conflicts += r.conflicts;
    }
    if (conflicts === 0) break;
  }
  await syncProfile(uid);
  await refreshComments();
  assertAccount(uid);
  useAppStore.getState().setLastSync(at);
  if (purgedFor !== uid) {
    const { error } = await requireSupabase().rpc('purge_deleted_records');
    if (!error) purgedFor = uid; // otherwise tried again next time
  }
  return { pushed, pulled, rejected: Object.values(useAppStore.getState().sync.records).filter((r) => r.rejected).length, at };
}

/** Shown on the Data & privacy screen, because background syncs fail quietly. */
export const useSyncStatus = create<{ syncing: boolean; error: string | null }>()(() => ({ syncing: false, error: null }));

const ODD_REPLY = 'The server sent an answer Seam doesn’t understand. Everything is still saved on this device.';

let running: Promise<SyncResult> | null = null;
let queued: Promise<SyncResult> | null = null;

/** Sync now. Never runs twice at once: a call during a sync runs right after it, so it covers changes made since. */
export function syncNow(): Promise<SyncResult> {
  if (!running) {
    useSyncStatus.setState({ syncing: true });
    running = run()
      .then(
        (r) => {
          useSyncStatus.setState({ error: null });
          return r;
        },
        (raw: unknown) => {
          // A reply that doesn't fit its schema is a list of technical issues, not a sentence.
          const e = raw instanceof z.ZodError ? new Error(ODD_REPLY, { cause: raw }) : raw;
          useSyncStatus.setState({ error: e instanceof Error ? e.message : 'Sync failed.' });
          throw e;
        },
      )
      .finally(() => {
        running = null;
        useSyncStatus.setState({ syncing: false });
      });
    return running;
  }
  queued ??= running
    .catch(() => undefined)
    .then(() => {
      queued = null;
      return syncNow();
    });
  return queued;
}

/** How many records have changes that aren't in the cloud yet. */
export function unsyncedCount(s: Pick<ReturnType<typeof useAppStore.getState>, 'matches' | 'sessions' | 'opponents' | 'tombstones' | 'sync'>): number {
  return KINDS.reduce((n, kind) => n + Object.values(bagOf(s, kind)).filter((r) => s.sync.records[r.id]?.stamp !== recordStamp(r)).length, s.tombstones.length);
}

export interface DeletedRecord {
  kind: 'match' | 'session';
  record: Match | PracticeSession;
  deletedAt: string;
}

/** Matches and sessions deleted in the last 30 days, newest first. */
export async function listDeleted(): Promise<DeletedRecord[]> {
  const load = async (kind: 'match' | 'session'): Promise<DeletedRecord[]> => {
    const { data, error } = await requireSupabase().from(TABLES[kind]).select('id,data,updated_at').eq('deleted', true).order('updated_at', { ascending: false }).limit(50);
    check(error, 'load deleted items');
    return ((data ?? []) as { id: string; data: unknown; updated_at: string }[]).flatMap((r) => {
      const parsed = SHAPES[kind].safeParse(r.data);
      return parsed.success ? [{ kind, record: parsed.data as Match | PracticeSession, deletedAt: r.updated_at }] : [];
    });
  };
  const [m, s] = await Promise.all([load('match'), load('session')]);
  return [...m, ...s].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/** Bring a deleted record back (its video only if it is still on a device). */
export async function restoreDeleted(d: DeletedRecord): Promise<void> {
  // Cloud copies were removed with the record.
  const video = d.record.video.map(({ remotePath: _gone, ...v }) => ({ ...v, cloudAt: new Date().toISOString() }));
  const record = { ...d.record, video, shareToken: undefined, updatedAt: new Date().toISOString() };
  const s = useAppStore.getState();
  s.setMediaTrash((t) => t.filter((x) => x.ownerId !== record.id));
  s.applyRemote(d.kind === 'match' ? { matches: [record as Match] } : { sessions: [record as PracticeSession] });
  await syncNow();
}

export interface SharedMatch {
  match: Match;
  comments: Comment[];
}

export async function fetchSharedMatch(token: string): Promise<SharedMatch | null> {
  if (!/^[a-f0-9]{16,64}$/i.test(token)) return null;
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_shared_match', { p_token: token });
  if (error) throw new Error('Could not open this shared match.');
  if (!data) return null;
  const parsed = matchShape.safeParse((data as { match: unknown }).match);
  if (!parsed.success) return null;
  return { match: parsed.data as unknown as Match, comments: ((data as { comments: Comment[] }).comments ?? []) };
}

export async function postSharedComment(token: string, t: number, author: string, body: string): Promise<Comment> {
  const cleanAuthor = author.trim().slice(0, 60);
  const cleanBody = body.trim().slice(0, 1000);
  if (!cleanAuthor || !cleanBody) throw new Error('Add your name and a comment.');
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('add_shared_comment', { p_token: token, p_t: Math.max(0, t), p_author: cleanAuthor, p_body: cleanBody });
  if (error) throw new Error(error.message.includes('too many') ? 'Slow down a little, then try again.' : 'Could not post your comment.');
  return data as Comment;
}
