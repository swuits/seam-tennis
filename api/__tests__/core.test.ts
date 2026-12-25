import { bearer, DetectDeps, handleDetect, handleShareVideo, pathBelongsTo } from '../_lib/core';

const USER = '11111111-2222-3333-4444-555555555555';
const MATCH = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const SR = 16000;

/** Two rallies of strikes inside one segment. */
function pcmWithRallies(): Float32Array {
  const out = new Float32Array(SR * 60);
  let s = 7;
  for (let i = 0; i < out.length; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    out[i] = (s / 2147483648 - 0.5) * 0.01;
  }
  const strikes = [5, 6.3, 7.5, 8.8, 35, 36.2, 37.4];
  strikes.forEach((t) => {
    const start = Math.round(t * SR);
    for (let i = 0; i < SR * 0.03; i++) out[start + i] += Math.sin(i * 1.7) * 0.8 * Math.exp(-i / (SR * 0.004));
  });
  return out;
}

const deps = (overrides: Partial<DetectDeps> = {}): DetectDeps => ({
  verifyUser: async (tok) => (tok === 'good' ? USER : null),
  download: async () => new Uint8Array([1, 2, 3]),
  decodeAudio: async () => pcmWithRallies(),
  ...overrides,
});

const body = (paths: string[]) => ({ segments: paths.map((path, i) => ({ path, offset: i * 120 })) });

describe('auth helpers', () => {
  test('bearer parsing', () => {
    expect(bearer('Bearer abc')).toBe('abc');
    expect(bearer('bearer  xyz ')).toBe('xyz');
    expect(bearer('Basic abc')).toBeNull();
    expect(bearer(null)).toBeNull();
  });

  test('paths must be inside the caller folder', () => {
    expect(pathBelongsTo(`${USER}/${MATCH}/seg-0.mp4`, USER)).toBe(true);
    expect(pathBelongsTo(`${USER}/${MATCH}/seg-12.webm`, USER.toUpperCase())).toBe(true);
    expect(pathBelongsTo(`${MATCH}/${MATCH}/seg-0.mp4`, USER)).toBe(false);
    expect(pathBelongsTo(`${USER}/../${MATCH}/seg-0.mp4`, USER)).toBe(false);
    expect(pathBelongsTo(`${USER}/${MATCH}/seg-0.exe`, USER)).toBe(false);
  });
});

describe('handleDetect', () => {
  test('rejects missing or bad tokens', async () => {
    expect((await handleDetect(null, body([]), deps())).status).toBe(401);
    expect((await handleDetect('Bearer bad', body([`${USER}/${MATCH}/seg-0.mp4`]), deps())).status).toBe(401);
  });

  test('rejects invalid bodies and other users\' files', async () => {
    expect((await handleDetect('Bearer good', { segments: [] }, deps())).status).toBe(400);
    expect((await handleDetect('Bearer good', 'nope', deps())).status).toBe(400);
    const other = await handleDetect('Bearer good', body([`${MATCH}/${MATCH}/seg-0.mp4`]), deps());
    expect(other.status).toBe(403);
  });

  test('finds points and offsets them by segment', async () => {
    const res = await handleDetect('Bearer good', body([`${USER}/${MATCH}/seg-0.mp4`, `${USER}/${MATCH}/seg-1.mp4`]), deps());
    expect(res.status).toBe(200);
    const { points, strikes } = res.body as { points: { startT: number }[]; strikes: number };
    expect(strikes).toBe(14);
    expect(points).toHaveLength(4);
    expect(points[2].startT).toBeCloseTo(120 + 5 - 1.5, 1);
  });

  test('a segment with no decodable audio is an error, not zero points', async () => {
    const res = await handleDetect('Bearer good', body([`${USER}/${MATCH}/seg-0.mp4`]), deps({ decodeAudio: async () => new Float32Array(0) }));
    expect(res.status).toBe(422);
    expect((res.body as { error: string }).error).toMatch(/No audio found/);
  });

  test('the same file cannot be listed many times to burn server time', async () => {
    expect((await handleDetect('Bearer good', body(Array(50).fill(`${USER}/${MATCH}/seg-0.mp4`)), deps())).status).toBe(400);
  });

  test('reports download failures without server details', async () => {
    const res = await handleDetect('Bearer good', body([`${USER}/${MATCH}/seg-0.mp4`]), deps({ download: async () => Promise.reject(new Error('gone')) }));
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain('gone');
  });
});

describe('handleShareVideo', () => {
  const shareDeps = {
    findShared: async (tok: string) =>
      tok === 'a'.repeat(32)
        ? { segments: [{ index: 0, offset: 0, remotePath: 'x/y/seg-0.mp4' }, { index: 1, offset: 120 }], folder: 'x/y' }
        : null,
    signUrls: async (paths: string[]) => paths.map((p) => `https://signed.example/${p}`),
  };

  test('validates the token format', async () => {
    expect((await handleShareVideo(null, shareDeps)).status).toBe(400);
    expect((await handleShareVideo('short', shareDeps)).status).toBe(400);
    expect((await handleShareVideo("'; drop table", shareDeps)).status).toBe(400);
  });

  test('404 for unknown links, signed URLs for backed-up segments only', async () => {
    expect((await handleShareVideo('b'.repeat(32), shareDeps)).status).toBe(404);
    const res = await handleShareVideo('a'.repeat(32), shareDeps);
    expect(res.body).toEqual({ segments: [{ index: 0, offset: 0, duration: undefined, url: 'https://signed.example/x/y/seg-0.mp4' }], analysis: 'https://signed.example/x/y/vision.json' });
  });

  test('a match that was never analysed has no analysis link', async () => {
    const res = await handleShareVideo('a'.repeat(32), { ...shareDeps, signUrls: async (paths) => paths.map((p) => (p.endsWith('.json') ? null : `https://signed.example/${p}`)) });
    expect(res.body).toMatchObject({ analysis: null, segments: [{ index: 0 }] });
  });

  test("never signs a file outside the match's own folder, whatever its record says", async () => {
    const signed: string[] = [];
    const stored = ['victim/match/seg-0.mp4', 'x/other/seg-0.mp4', 'x/y/../../victim/match/seg-0.mp4', 'x/yy/seg-0.mp4', 7 as unknown as string, 'x/y/seg-1.mp4'];
    await handleShareVideo('a'.repeat(32), {
      findShared: async () => ({ folder: 'x/y', segments: stored.map((remotePath, index) => ({ index, offset: index, remotePath })) }),
      signUrls: async (paths) => {
        signed.push(...paths);
        return paths.map((p) => `https://signed.example/${p}`);
      },
    });
    expect(signed.sort()).toEqual(['x/y/seg-1.mp4', 'x/y/vision.json']);
  });

  describe('a recording too big to upload whole', () => {
    const coachCopy = [{ offset: 9, duration: 15.5 }, { offset: 89, duration: 7.5 }];
    const share = (segments: { index: number; offset: number; remotePath?: string }[], copy: unknown = coachCopy) =>
      handleShareVideo('a'.repeat(32), { ...shareDeps, findShared: async () => ({ folder: 'x/y', segments, coachCopy: copy }) });

    test('plays the small copy, on the match clock', async () => {
      expect((await share([{ index: 0, offset: 0 }])).body).toMatchObject({
        segments: [
          { index: 0, offset: 9, duration: 15.5, url: 'https://signed.example/x/y/coach-0.mp4' },
          { index: 1, offset: 89, duration: 7.5, url: 'https://signed.example/x/y/coach-1.mp4' },
        ],
      });
    });
    test('the full video wins when all of it is there', async () => {
      expect((await share([{ index: 0, offset: 0, remotePath: 'x/y/seg-0.mp4' }])).body).toMatchObject({ segments: [{ url: 'https://signed.example/x/y/seg-0.mp4' }] });
    });
    test('a malformed copy is ignored', async () => {
      expect((await share([{ index: 0, offset: 0 }], [{ offset: 'x' }, null])).body).toMatchObject({ segments: [] });
      expect((await share([{ index: 0, offset: 0 }], 'nope')).body).toMatchObject({ segments: [] });
    });
  });
});
