import { flightMs, judgeSwing, keepUpsLayout, LATE_MS } from '@/domain/keepUps';

test('every hit makes the next flight quicker, down to a limit a person can still play', () => {
  const flights = Array.from({ length: 60 }, (_, i) => flightMs(i));
  flights.slice(1).forEach((ms, i) => expect(ms).toBeLessThanOrEqual(flights[i]));
  expect(flights[5]).toBeLessThan(flights[0]);
  expect(flights[59]).toBeGreaterThanOrEqual(500);
});

test('you can only reach the ball as it drops', () => {
  expect(judgeSwing(400, 1000)).toBe('early');
  expect(judgeSwing(800, 1000)).toBe('hit');
  expect(judgeSwing(1000 + LATE_MS, 1000)).toBe('hit');
  expect(judgeSwing(1001 + LATE_MS, 1000)).toBe('late');
});

test('a nervous double tap counts once, at any speed', () => {
  expect(judgeSwing(60, flightMs(0))).toBe('same');
  expect(judgeSwing(60, flightMs(500))).toBe('same');
});

test('tapping as fast as you can does not win', () => {
  const flight = flightMs(0);
  const first = Array.from({ length: 20 }, (_, i) => judgeSwing((i + 1) * 100, flight)).find((s) => s !== 'same');
  expect(first).toBe('early');
});

test.each([[93, 118, 60], [120, 140, 73], [191, 330, 84]])('in a %i by %i box the ball drops to the net and rests clear of the words', (width, height, words) => {
  const { ball, lift, floor, roof } = keepUpsLayout({ width, height }, words);
  const wordsEnd = (height - words) / 2 + lift; // up from the net
  expect(floor).toBeLessThan(10);
  expect(floor + ball).toBeLessThan(wordsEnd);
  expect(wordsEnd + words).toBeLessThan(height);
  expect(floor + roof + ball).toBeLessThan(height);
  expect(ball).toBeGreaterThanOrEqual(18);
});
