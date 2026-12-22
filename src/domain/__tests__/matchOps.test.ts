import {
  addPoint,
  addSegment,
  applyDetectedTimes,
  createMatch,
  insertPointAfter,
  mergeComments,
  removePoint,
  setStatus,
  undoLastPoint,
  updateDetails,
  updatePoint,
} from '../matchOps';
import { DEFAULT_FORMAT, Match, Point } from '../types';

const base = (): Match =>
  createMatch({ id: 'm', myName: '  Sam ', opponentName: '', format: { ...DEFAULT_FORMAT, bestOf: 1 }, now: '2026-12-01T00:00:00Z' });

const pt = (id: string, winner: 'me' | 'opp' = 'me', extra: Partial<Point> = {}): Point => ({ id, winner, ...extra });

describe('createMatch', () => {
  test('trims names and applies defaults', () => {
    const m = base();
    expect(m.myName).toBe('Sam');
    expect(m.opponentName).toBe('Opponent');
    expect(m.status).toBe('live');
    expect(m.firstServer).toBe('me');
    expect(createMatch({ id: 'x', myName: '', opponentName: 'Al' }).myName).toBe('Me');
  });
});

describe('point editing', () => {
  test('add, update, remove and undo never mutate the input', () => {
    const m0 = base();
    const m1 = addPoint(m0, pt('a'));
    expect(m0.points).toHaveLength(0);
    expect(m1.points).toHaveLength(1);
    const m2 = updatePoint(m1, 'a', { winner: 'opp' });
    expect(m2.points[0].winner).toBe('opp');
    expect(m1.points[0].winner).toBe('me');
    expect(updatePoint(m2, 'missing', { winner: 'me' })).toBe(m2);
    expect(removePoint(m2, 'a').points).toHaveLength(0);
    expect(removePoint(m2, 'missing')).toBe(m2);
    expect(undoLastPoint(m2).points).toHaveLength(0);
    expect(undoLastPoint(m0)).toBe(m0);
  });

  test('match becomes finished at match point and live again if a point is fixed', () => {
    let m = base();
    for (let i = 0; i < 24; i++) m = addPoint(m, pt(String(i)));
    expect(m.status).toBe('finished');
    expect(addPoint(m, pt('extra')).points).toHaveLength(24);
    const fixed = updatePoint(m, '23', { winner: 'opp' });
    expect(fixed.status).toBe('live');
  });

  test('insert a forgotten point', () => {
    let m = addPoint(addPoint(base(), pt('a')), pt('c'));
    m = insertPointAfter(m, 'a', pt('b', 'opp'));
    expect(m.points.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(insertPointAfter(m, null, pt('z')).points[0].id).toBe('z');
    expect(insertPointAfter(m, 'nope', pt('q'))).toBe(m);
  });

  test('details, status, segments and comments', () => {
    const m = updateDetails(base(), { opponentName: 'Alex' });
    expect(m.opponentName).toBe('Alex');
    expect(setStatus(m, 'abandoned').status).toBe('abandoned');
    const withSeg = addSegment(addSegment(m, { index: 1, uri: 'b', offset: 120 }), { index: 0, uri: 'a', offset: 0 });
    expect(withSeg.video.map((v) => v.index)).toEqual([0, 1]);
    expect(addSegment(withSeg, { index: 0, uri: 'a2', offset: 0 }).video[0].uri).toBe('a2');
    const c = mergeComments(m, [
      { id: '2', t: 30, author: 'Coach', body: 'Split step', createdAt: '' },
      { id: '1', t: 10, author: 'Coach', body: 'Toss', createdAt: '' },
    ]);
    expect(c.comments.map((x) => x.id)).toEqual(['1', '2']);
    expect(mergeComments(c, [{ id: '1', t: 10, author: 'Coach', body: 'Edited', createdAt: '' }]).comments[0].body).toBe('Edited');
  });
});

describe('applyDetectedTimes', () => {
  const detected = [
    { startT: 5, endT: 15, rallyEstimate: 4 },
    { startT: 40, endT: 52, rallyEstimate: 6 },
    { startT: 80, endT: 88, rallyEstimate: 2 },
  ];

  test('snaps tap-estimated points to the nearest rally before the tap', () => {
    let m = base();
    m = addPoint(m, pt('a', 'me', { startT: 4, endT: 16 }));
    m = addPoint(m, pt('b', 'opp', { startT: 42, endT: 54 }));
    const out = applyDetectedTimes(m, detected);
    expect(out.points[0]).toMatchObject({ startT: 5, endT: 15, autoDetected: true, rallyLength: 4 });
    expect(out.points[1]).toMatchObject({ startT: 40, endT: 52, autoDetected: true });
  });

  test('fills untimed points in order and leaves live-detected points alone', () => {
    let m = base();
    m = addPoint(m, pt('live', 'me', { startT: 5, endT: 15, autoDetected: true }));
    m = addPoint(m, pt('x'));
    m = addPoint(m, pt('y'));
    const out = applyDetectedTimes(m, detected);
    expect(out.points[0]).toMatchObject({ startT: 5, endT: 15 });
    expect(out.points[1]).toMatchObject({ startT: 5, endT: 15 });
    expect(out.points[2]).toMatchObject({ startT: 40, endT: 52 });
  });

  test('a tap far from any rally keeps its estimate', () => {
    const m = addPoint(base(), pt('a', 'me', { startT: 200, endT: 210 }));
    expect(applyDetectedTimes(m, detected).points[0]).toMatchObject({ startT: 200, endT: 210 });
    expect(applyDetectedTimes(m, detected).points[0].autoDetected).toBeUndefined();
  });

  test('more points than rallies leaves the rest untimed', () => {
    let m = base();
    ['a', 'b', 'c', 'd'].forEach((id) => {
      m = addPoint(m, pt(id));
    });
    const out = applyDetectedTimes(m, detected);
    expect(out.points[3].startT).toBeUndefined();
  });
});
