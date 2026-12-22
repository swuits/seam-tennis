/**
 * Sync against a tiny in-memory fake of the Supabase query builder.
 */
import { DEFAULT_FORMAT, Match } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

type Row = { id: string; data: unknown; deleted: boolean; updated_at: string; match_id?: string; [k: string]: unknown };

const mockDb: Record<string, Row[]> = {};
const mockRpc = jest.fn();

function mockTable(name: string) {
  mockDb[name] = mockDb[name] ?? [];
  let rows = () => mockDb[name];
  const filters: ((r: Row) => boolean)[] = [];
  const builder = {
    select: () => builder,
    order: () => builder,
    limit: () => builder,
    gt: (col: string, v: string) => {
      filters.push((r) => String(r[col]) > v);
      return builder;
    },
    in: (col: string, vals: string[]) => {
      filters.push((r) => vals.includes(String(r[col])));
      return builder;
    },
    eq: (col: string, v: unknown) => {
      filters.push((r) => r[col] === v);
      return builder;
    },
    upsert: async (incoming: Row[]) => {
      incoming.forEach((r) => {
        mockDb[name] = [...mockDb[name].filter((x) => x.id !== r.id), r];
      });
      return { error: null };
    },
    update: (patch: Partial<Row>) => {
      const pending = { patch };
      return {
        eq: async (col: string, v: unknown) => {
          mockDb[name] = mockDb[name].map((r) => (r[col] === v ? { ...r, ...pending.patch } : r));
          return { error: null };
        },
      };
    },
    then: (resolve: (v: { data: Row[]; error: null }) => void) => resolve({ data: rows().filter((r) => filters.every((f) => f(r))), error: null }),
  };
  rows = () => mockDb[name];
  return builder;
}

jest.mock('@/lib/supabase', () => ({
  isCloudEnabled: true,
  requireSupabase: () => ({ from: (n: string) => mockTable(n), rpc: (...a: unknown[]) => mockRpc(...a) }),
  webBaseUrl: () => 'https://seam.test',
}));

// Imported after the mock is registered.
// eslint-disable-next-line import/first
import { fetchSharedMatch, postSharedComment, syncNow } from '@/lib/sync';

const remoteMatch = (id: string, updatedAt: string, extra: Partial<Match> = {}): Match => ({
  id,
  kind: 'singles',
  myName: 'Me',
  opponentName: 'Remote',
  format: DEFAULT_FORMAT,
  firstServer: 'me',
  points: [],
  status: 'live',
  createdAt: updatedAt,
  updatedAt,
  video: [],
  comments: [],
  ...extra,
});

beforeEach(() => {
  Object.keys(mockDb).forEach((k) => delete mockDb[k]);
  useAppStore.getState().resetAll();
  mockRpc.mockReset();
});

describe('syncNow', () => {
  test('pushes local records and pulls remote ones', async () => {
    const local = useAppStore.getState().createMatch({ myName: 'Me', opponentName: 'Local' });
    mockDb.matches = [{ id: 'r1', data: remoteMatch('r1', '2026-12-20T00:00:00Z'), deleted: false, updated_at: '2026-12-20T00:00:00Z' }];
    const res = await syncNow();
    expect(mockDb.matches.map((r) => r.id).sort()).toEqual([local.id, 'r1'].sort());
    expect(useAppStore.getState().matches.r1.opponentName).toBe('Remote');
    expect(res.pushed).toBeGreaterThanOrEqual(2); // match + opponent
    expect(useAppStore.getState().lastSyncAt).toBe(res.at);
  });

  test('newest copy wins on conflict', async () => {
    const m = useAppStore.getState().createMatch({ myName: 'Me', opponentName: 'Old' });
    useAppStore.getState().setLastSync('2999-01-01T00:00:00Z'); // nothing local is "changed"
    mockDb.matches = [{ id: m.id, data: { ...m, opponentName: 'Newer', updatedAt: '3000-01-01T00:00:00Z' }, deleted: false, updated_at: '3000-01-01T00:00:00Z' }];
    await syncNow();
    expect(useAppStore.getState().matches[m.id].opponentName).toBe('Newer');
  });

  test('rejects malformed remote rows', async () => {
    mockDb.matches = [{ id: 'bad', data: { id: 'bad', points: 'nope' }, deleted: false, updated_at: '2026-12-20T00:00:00Z' }];
    await syncNow();
    expect(useAppStore.getState().matches.bad).toBeUndefined();
  });

  test('pushes deletes as tombstones and applies remote deletes', async () => {
    const m = useAppStore.getState().createMatch({ myName: 'Me', opponentName: 'Gone' });
    await syncNow();
    useAppStore.getState().deleteMatch(m.id);
    await syncNow();
    expect(mockDb.matches.find((r) => r.id === m.id)?.deleted).toBe(true);
    expect(useAppStore.getState().tombstones).toEqual([]);

    useAppStore.getState().applyRemote({ matches: [remoteMatch('x', '2026-12-21T00:00:00Z')] });
    mockDb.matches = [{ id: 'x', data: {}, deleted: true, updated_at: '3000-01-01T00:00:00Z' }];
    await syncNow();
    expect(useAppStore.getState().matches.x).toBeUndefined();
  });

  test('merges coach comments for shared matches', async () => {
    useAppStore.getState().applyRemote({ matches: [remoteMatch('s1', '2026-12-21T00:00:00Z', { shareToken: 'a'.repeat(32) })] });
    mockDb.match_comments = [{ id: 'c1', match_id: 's1', t: 12, author: 'Coach', body: 'Watch the toss', created_at: '2026-12-21T01:00:00Z', data: null, deleted: false, updated_at: '' }];
    await syncNow();
    expect(useAppStore.getState().matches.s1.comments).toEqual([
      { id: 'c1', t: 12, author: 'Coach', body: 'Watch the toss', createdAt: '2026-12-21T01:00:00Z' },
    ]);
  });
});

describe('shared matches', () => {
  test('rejects malformed tokens without a network call', async () => {
    expect(await fetchSharedMatch('../etc')).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('loads a shared match', async () => {
    mockRpc.mockResolvedValue({ data: { match: remoteMatch('s', '2026-12-01T00:00:00Z'), comments: [] }, error: null });
    const res = await fetchSharedMatch('a'.repeat(32));
    expect(res?.match.opponentName).toBe('Remote');
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await fetchSharedMatch('a'.repeat(32))).toBeNull();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(fetchSharedMatch('a'.repeat(32))).rejects.toThrow('Could not open');
  });

  test('posting a comment validates and trims input', async () => {
    await expect(postSharedComment('a'.repeat(32), 1, ' ', 'hi')).rejects.toThrow('Add your name');
    mockRpc.mockResolvedValue({ data: { id: 'c', t: 1, author: 'Coach', body: 'Nice', createdAt: '' }, error: null });
    await postSharedComment('a'.repeat(32), -5, '  Coach ', ' Nice ');
    expect(mockRpc).toHaveBeenCalledWith('add_shared_comment', { p_token: 'a'.repeat(32), p_t: 0, p_author: 'Coach', p_body: 'Nice' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'too many comments' } });
    await expect(postSharedComment('a'.repeat(32), 1, 'C', 'B')).rejects.toThrow('Slow down');
  });
});
