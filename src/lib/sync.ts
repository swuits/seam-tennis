/**
 * Two-way sync between the local store and Supabase.
 * Last write wins per record (by updatedAt). Video files are uploaded separately.
 */
import { z } from 'zod';
import { mergeComments } from '@/domain/matchOps';
import { Comment, Match, Opponent, PracticeSession } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';
import { requireSupabase } from './supabase';

type Table = 'matches' | 'practice_sessions' | 'opponents';

interface Row {
  id: string;
  data: unknown;
  deleted: boolean;
  updated_at: string;
}

// Minimal shape checks: never trust what comes back over the network.
const matchShape = z.object({ id: z.string(), points: z.array(z.object({ id: z.string(), winner: z.enum(['me', 'opp']) }).passthrough()), format: z.object({}).passthrough(), updatedAt: z.string() }).passthrough();
const sessionShape = z.object({ id: z.string(), drills: z.array(z.object({}).passthrough()), updatedAt: z.string() }).passthrough();
const opponentShape = z.object({ id: z.string(), name: z.string() }).passthrough();
const commentShape = z.object({ id: z.string(), t: z.number(), author: z.string(), body: z.string(), created_at: z.string(), match_id: z.string() });

export interface SyncResult {
  pushed: number;
  pulled: number;
  at: string;
}

async function push(table: Table, items: { id: string; updatedAt?: string; createdAt?: string }[]): Promise<number> {
  if (items.length === 0) return 0;
  const sb = requireSupabase();
  const rows = items.map((item) => ({
    id: item.id,
    data: item,
    deleted: false,
    updated_at: item.updatedAt ?? item.createdAt ?? new Date().toISOString(),
    ...(table === 'matches' ? { share_token: (item as Match).shareToken ?? null } : {}),
  }));
  const { error } = await sb.from(table).upsert(rows, { onConflict: 'id' });
  if (error) throw new Error(`Could not save ${table.replace('_', ' ')}: ${error.message}`);
  return rows.length;
}

async function pull(table: Table, since: string | null): Promise<Row[]> {
  const sb = requireSupabase();
  let query = sb.from(table).select('id,data,deleted,updated_at').order('updated_at', { ascending: true }).limit(1000);
  if (since) query = query.gt('updated_at', since);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load ${table.replace('_', ' ')}: ${error.message}`);
  return (data ?? []) as Row[];
}

function parseRows<T>(rows: Row[], shape: z.ZodType): { live: T[]; deleted: string[] } {
  const live: T[] = [];
  const deleted: string[] = [];
  rows.forEach((r) => {
    if (r.deleted) {
      deleted.push(r.id);
      return;
    }
    const parsed = shape.safeParse(r.data);
    if (parsed.success) live.push(parsed.data as T);
  });
  return { live, deleted };
}

async function pushTombstones(): Promise<number> {
  const { tombstones, clearTombstones } = useAppStore.getState();
  if (tombstones.length === 0) return 0;
  const sb = requireSupabase();
  const tableFor = { match: 'matches', session: 'practice_sessions', opponent: 'opponents' } as const;
  for (const t of tombstones) {
    const { error } = await sb.from(tableFor[t.kind]).update({ deleted: true, updated_at: new Date().toISOString() }).eq('id', t.id);
    if (error) throw new Error(`Could not delete: ${error.message}`);
  }
  clearTombstones(tombstones.map((t) => t.id));
  return tombstones.length;
}

async function pullComments(matchIds: string[]): Promise<Record<string, Comment[]>> {
  if (matchIds.length === 0) return {};
  const sb = requireSupabase();
  const { data, error } = await sb.from('match_comments').select('id,t,author,body,created_at,match_id').in('match_id', matchIds.slice(0, 200));
  if (error) throw new Error(`Could not load comments: ${error.message}`);
  return (data ?? []).reduce<Record<string, Comment[]>>((acc, raw) => {
    const c = commentShape.safeParse(raw);
    if (!c.success) return acc;
    const list = acc[c.data.match_id] ?? [];
    return { ...acc, [c.data.match_id]: [...list, { id: c.data.id, t: c.data.t, author: c.data.author, body: c.data.body, createdAt: c.data.created_at }] };
  }, {});
}

export async function syncNow(): Promise<SyncResult> {
  const state = useAppStore.getState();
  const since = state.lastSyncAt;
  const changed = <T extends { updatedAt?: string; createdAt?: string }>(items: T[]): T[] =>
    since ? items.filter((i) => (i.updatedAt ?? i.createdAt ?? '') > since) : items;

  const startedAt = new Date().toISOString();
  let pushed = await pushTombstones();
  pushed += await push('matches', changed(Object.values(state.matches)));
  pushed += await push('practice_sessions', changed(Object.values(state.sessions)));
  pushed += await push('opponents', changed(Object.values(state.opponents)));

  const [m, s, o] = await Promise.all([pull('matches', since), pull('practice_sessions', since), pull('opponents', since)]);
  const matches = parseRows<Match>(m, matchShape);
  const sessions = parseRows<PracticeSession>(s, sessionShape);
  const opponents = parseRows<Opponent>(o, opponentShape);

  useAppStore.getState().applyRemote({
    matches: matches.live,
    sessions: sessions.live,
    opponents: opponents.live,
    deleted: [
      ...matches.deleted.map((id) => ({ kind: 'match' as const, id })),
      ...sessions.deleted.map((id) => ({ kind: 'session' as const, id })),
      ...opponents.deleted.map((id) => ({ kind: 'opponent' as const, id })),
    ],
  });

  // Coach comments arrive through share links, so always refresh them for shared matches.
  const shared = Object.values(useAppStore.getState().matches).filter((x) => x.shareToken);
  const comments = await pullComments(shared.map((x) => x.id));
  Object.entries(comments).forEach(([id, list]) => {
    useAppStore.getState().mutateMatch(id, (match) => mergeComments(match, list));
  });

  useAppStore.getState().setLastSync(startedAt);
  return { pushed, pulled: m.length + s.length + o.length, at: startedAt };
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
