import { DEFAULT_FORMAT, Match } from '@/domain/types';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ isCloudEnabled: true, requireSupabase: () => ({ rpc: (...a: unknown[]) => mockRpc(...a) }), webBaseUrl: () => 'https://seam.test' }));

// eslint-disable-next-line import/first
import { fetchSharedMatch, postSharedComment } from '@/lib/sync';

const remoteMatch = (id: string, updatedAt: string): Match => ({ id, kind: 'singles', myName: 'Me', opponentName: 'Remote', format: DEFAULT_FORMAT, firstServer: 'me', points: [], status: 'live', createdAt: updatedAt, updatedAt, video: [], comments: [] });

beforeEach(() => mockRpc.mockReset());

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
