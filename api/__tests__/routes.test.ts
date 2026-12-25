/**
 * HTTP wrappers around the core handlers, with the real Supabase/ffmpeg deps mocked.
 */
jest.mock('../_lib/deps', () => ({
  detectDeps: {
    verifyUser: async (t: string) => (t === 'good' ? '11111111-2222-3333-4444-555555555555' : null),
    download: async () => new Uint8Array(0),
    decodeAudio: async () => new Float32Array(16000),
  },
  shareDeps: () => ({
    findShared: async () => ({ segments: [], folder: 'u/m' }),
    signUrls: async (paths: string[]) => paths.map(() => null),
  }),
}));

// eslint-disable-next-line import/first
import { POST } from '../detect-points';
// eslint-disable-next-line import/first
import { GET } from '../share-video';

const post = (body: string, auth?: string): Request =>
  new Request('https://x/api/detect-points', { method: 'POST', body, headers: auth ? { authorization: auth } : {} });

describe('POST /api/detect-points', () => {
  test('bad JSON is a 400', async () => {
    expect((await POST(post('{nope'))).status).toBe(400);
  });

  test('requires auth', async () => {
    expect((await POST(post('{}'))).status).toBe(401);
  });

  test('analyses an owned segment', async () => {
    const res = await POST(
      post(
        JSON.stringify({ segments: [{ path: '11111111-2222-3333-4444-555555555555/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/seg-0.mp4', offset: 0 }] }),
        'Bearer good',
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ points: [], strikes: 0 });
  });
});

describe('GET /api/share-video', () => {
  test('validates and responds', async () => {
    expect((await GET(new Request('https://x/api/share-video'))).status).toBe(400);
    const ok = await GET(new Request(`https://x/api/share-video?token=${'a'.repeat(32)}`));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ segments: [], analysis: null });
  });
});
