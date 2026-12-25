import { backoffMs, formatBytes, minutesOfVideo, planCleanup } from '@/domain/cloudBudget';

test('sizes in plain words', () => {
  expect([0, 4_200, 19_000_000, 1_180_000_000].map(formatBytes)).toEqual(['0 KB', '4 KB', '19 MB', '1.2 GB']);
  expect(minutesOfVideo(700_000_000)).toBe(35);
  expect(minutesOfVideo(-5)).toBe(0);
});

test('waits grow, then level off', () => {
  expect([0, 1, 2, 10].map((n) => backoffMs(n))).toEqual([2000, 4000, 8000, 60_000]);
  expect(backoffMs(5000, 10)).toBe(10);
});

test('planCleanup takes the oldest spare copies first and stops when there is room', () => {
  const item = (ownerId: string, extra = {}) => ({ ownerId, bytes: 10, playedAt: ownerId, wanted: false, safeOnDevice: true, ...extra });
  expect(planCleanup([item('c'), item('a'), item('b')], 15)).toEqual({ remove: ['a', 'b'], enough: true });
  expect(planCleanup([item('a', { wanted: true }), item('b', { safeOnDevice: false })], 5)).toEqual({ remove: [], enough: false });
  expect(planCleanup([], 0)).toEqual({ remove: [], enough: true });
});
