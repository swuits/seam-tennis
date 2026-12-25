import { pageMove, pathOf, posterOn } from '../pageMove';

test.each([
  ['/', '/matches', false, 'tab-right'],
  ['/profile', '/practice', false, 'tab-left'],
  ['/matches', '/match/m1', false, 'push'],
  ['/match/m1', '/match/m1/review', false, 'push'],
  ['/match/m1/review', '/match/m1', true, 'back'],
  ['/match/m1', '/matches', false, 'back'],
  ['/', '/match/new', false, 'sheet-up'],
  ['/match/new', '/', true, 'sheet-down'],
  ['/match/m1', '/auth', false, 'sheet-up'],
  ['/auth', '/match/m1', true, 'sheet-down'],
  ['/match/import', '/match/m9', false, 'push'],
  ['/match/new', '/match/m9/live', false, 'enter-court'],
  ['/match/m9/live', '/match/m9', false, 'leave-court'],
  ['/welcome', '/', false, 'leave-court'],
] as const)('%s to %s (back: %s) is %s', (from, to, back, move) => {
  expect(pageMove(from, to, back)).toBe(move);
});

test('only a match page carries a poster', () => {
  expect(posterOn('/match/m1')).toBe('m1');
  expect(posterOn('/match/a%20b')).toBe('a b');
  for (const path of ['/match/new', '/match/import', '/match/m1/live', '/matches', '/']) expect(posterOn(path)).toBeNull();
});

test('reads the path from any kind of link', () => {
  expect(pathOf('/match/new?quick=1')).toBe('/match/new');
  expect(pathOf({ pathname: '/match/[id]/review', params: { id: 'm1', t: '4' } })).toBe('/match/m1/review');
  expect(pathOf({ pathname: '/match/[id]' })).toBe('/match/');
  expect(pathOf(undefined)).toBeNull();
});
