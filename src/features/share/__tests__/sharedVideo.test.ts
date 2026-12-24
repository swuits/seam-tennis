import { fetchSharedVideo, momentLink, startFrom } from '../sharedVideo';

jest.mock('@/lib/supabase', () => ({ webBaseUrl: () => 'https://seam.test', requireSupabase: () => ({}), isCloudEnabled: false }));

const TOKEN = 'a'.repeat(32);
const VISION = { version: 1, court: null, ball: [[1, 0.5, 0.5]], bounces: [], hits: [], players: [] };
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;
const serve = (routes: Record<string, () => Response>) => {
  global.fetch = jest.fn(async (url: string) => {
    const hit = Object.keys(routes).find((k) => String(url).startsWith(k));
    if (!hit) throw new Error(`unexpected ${url}`);
    return routes[hit]();
  }) as unknown as typeof fetch;
};
const API = 'https://seam.test/api/share-video';
const segments = [{ index: 0, offset: 0, duration: 60, url: 'https://files.test/0.mp4' }];

test('returns playable parts and the analysis', async () => {
  serve({ [API]: () => reply({ segments, analysis: 'https://files.test/vision.json' }), 'https://files.test/vision.json': () => reply(VISION) });
  const v = await fetchSharedVideo(TOKEN);
  expect(v.segments).toEqual([{ index: 0, offset: 0, duration: 60, uri: 'https://files.test/0.mp4' }]);
  expect(v.vision?.ball).toHaveLength(1);
});

test('the video still plays when the analysis is missing, broken or malformed', async () => {
  const cases = [() => reply(null, false), () => reply({ nope: true }), () => { throw new Error('offline'); }];
  for (const bad of cases) {
    serve({ [API]: () => reply({ segments, analysis: 'https://files.test/vision.json' }), 'https://files.test/vision.json': bad });
    const v = await fetchSharedVideo(TOKEN);
    expect(v.segments).toHaveLength(1);
    expect(v.vision).toBeUndefined();
  }
});

test('works with a server that does not send an analysis yet', async () => {
  serve({ [API]: () => reply({ segments }) });
  expect((await fetchSharedVideo(TOKEN)).vision).toBeUndefined();
});

test('a failing server is an error, not an empty video', async () => {
  serve({ [API]: () => reply({ error: 'x' }, false) });
  await expect(fetchSharedVideo(TOKEN)).rejects.toThrow(/video/i);
});

test('links to a moment, and reads it back', () => {
  expect(momentLink(TOKEN, 83.46)).toBe(`https://seam.test/share/${TOKEN}?t=83.5`);
  expect(startFrom('83.5')).toBe(83.5);
  expect([startFrom(undefined), startFrom('abc'), startFrom('-4'), startFrom('Infinity')]).toEqual([0, 0, 0, 0]);
});
