import { duplicateOpponents, losesWork, mergeMatch, mergeSession, mergeVideo, sameJson } from '@/domain/merge';
import { DEFAULT_FORMAT, Match, PracticeSession, VideoSegment } from '@/domain/types';

const match = (extra: Partial<Match> = {}): Match => ({ id: 'm', kind: 'singles', myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'me', points: [], status: 'live', createdAt: '1', updatedAt: '1', video: [], comments: [], ...extra });
const session = (extra: Partial<PracticeSession> = {}): PracticeSession => ({ id: 's', title: 'Serve', startedAt: '1', drills: [], video: [], updatedAt: '1', ...extra });
const seg = (index: number, extra: Partial<VideoSegment> = {}): VideoSegment => ({ index, uri: `local-${index}`, offset: index * 60, ...extra });
const note = (id: string, t: number) => ({ id, t, author: 'C', body: 'b', createdAt: '1' });

test('sameJson ignores key order and undefined, but not array order', () => {
  expect(sameJson({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1, d: undefined })).toBe(true);
  expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  expect(sameJson([1], { 0: 1 })).toBe(false);
  expect(sameJson(null, {})).toBe(false);
});

test('a small copy made for coaches survives a merge, and stays gone once removed', () => {
  const copy = [{ offset: 9, duration: 7.5 }];
  expect(mergeMatch(match({ updatedAt: '2' }), match({ coachCopy: copy })).coachCopy).toEqual(copy);
  expect(mergeMatch(match({ updatedAt: '2', coachCopy: [] }), match({ coachCopy: copy })).coachCopy).toEqual([]);
});

describe('mergeVideo', () => {
  test('keeps every part and plays the local file', () => {
    const out = mergeVideo([seg(1), seg(0)], [seg(0, { uri: 'other-phone', duration: 60 }), seg(2)]);
    expect(out.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(out[0]).toMatchObject({ uri: 'local-0', duration: 60 });
  });

  test('the latest cloud change wins, in both directions', () => {
    const uploaded = seg(0, { remotePath: 'p', cloudAt: '1' });
    const cleaned = seg(0, { cloudAt: '2' });
    expect(mergeVideo([uploaded], [cleaned])[0].remotePath).toBeUndefined();
    expect(mergeVideo([cleaned], [uploaded])[0].remotePath).toBeUndefined();
    expect(mergeVideo([cleaned], [seg(0, { remotePath: 'again', cloudAt: '3' })])[0].remotePath).toBe('again');
    // Uploads made before cloudAt existed
    expect(mergeVideo([seg(0)], [seg(0, { remotePath: 'p' })])[0].remotePath).toBe('p');
    expect(mergeVideo([seg(0, { remotePath: 'p' })], [seg(0)])[0].remotePath).toBe('p');
  });
});

describe('mergeMatch', () => {
  test('gives the same result on both devices', () => {
    const a = match({ updatedAt: '2', points: [{ id: 'p1', winner: 'me' }], comments: [note('c2', 5)], shareToken: 'tok' });
    const b = match({ updatedAt: '3', points: [{ id: 'p2', winner: 'opp' }], comments: [note('c1', 5)], cloudCopy: 'keep' });
    const ab = mergeMatch(a, b);
    expect(sameJson(ab, mergeMatch(b, a))).toBe(true);
    expect(ab).toMatchObject({ points: [{ id: 'p2' }], shareToken: 'tok', cloudCopy: 'keep' });
    expect(ab.comments.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  test('a share link switched off stays off', () => {
    const on = match({ updatedAt: '9', shareToken: 'tok' });
    const off = match({ updatedAt: '2', revokedTokens: ['tok'] });
    expect(mergeMatch(on, off).shareToken).toBeUndefined();
    expect(mergeMatch(match({ updatedAt: '9', shareToken: 'new' }), off).shareToken).toBe('new');
  });
});

test('mergeSession: the newest drills win, notes and the end time are kept', () => {
  const out = mergeSession(session({ updatedAt: '5', title: 'New' }), session({ updatedAt: '4', notes: 'Toss higher', endedAt: '4' }));
  expect(out).toMatchObject({ title: 'New', notes: 'Toss higher', endedAt: '4' });
});

describe('losesWork', () => {
  const p = (id: string, winner: 'me' | 'opp' = 'me') => ({ id, winner });
  test('points missing or different in the winner count; a subset does not', () => {
    expect(losesWork(match({ points: [p('1')] }), match({ points: [p('1'), p('2')] }))).toBe(false);
    expect(losesWork(match({ points: [p('1'), p('3')] }), match({ points: [p('1'), p('2')] }))).toBe(true);
    expect(losesWork(match({ points: [p('1', 'opp')] }), match({ points: [p('1')] }))).toBe(true);
  });
  test('practice attempts', () => {
    const drill = (n: number, ok = true) => ({ id: 'd', name: 'Serve', kind: 'serve' as const, attempts: Array.from({ length: n }, () => ({ ok })) });
    expect(losesWork(session({ drills: [drill(2)] }), session({ drills: [drill(3)] }))).toBe(false);
    expect(losesWork(session({ drills: [drill(3)] }), session({ drills: [drill(2)] }))).toBe(true);
    expect(losesWork(session({ drills: [drill(2, false)] }), session({ drills: [drill(3)] }))).toBe(true);
    expect(losesWork(session({ drills: [drill(1)] }), session())).toBe(true);
    expect(losesWork(session({ drills: [drill(0)] }), session())).toBe(false);
    expect(losesWork(match(), session())).toBe(false);
  });
});

test('duplicateOpponents: every device picks the same survivor', () => {
  const list = [
    { id: 'b', name: 'Alex', createdAt: '2' },
    { id: 'a', name: ' alex', createdAt: '2' },
    { id: 'c', name: 'Sam', createdAt: '1' },
  ];
  expect(duplicateOpponents(list)).toEqual({ b: 'a' });
  expect(duplicateOpponents([...list].reverse())).toEqual({ b: 'a' });
});
