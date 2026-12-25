import { EMPTY_PLAYER, hoursSinceStrung, kgToUnit, parseLevel, parsePlayer, unitToKg } from '@/domain/player';

test('levels are checked against each rating system', () => {
  expect(parseLevel('ntrp', '4.5')).toEqual({ value: 4.5 });
  expect(parseLevel('ntrp', '4,5')).toEqual({ value: 4.5 });
  expect(parseLevel('ntrp', '4.3')).toEqual({ error: 'NTRP moves in steps of 0.5.' });
  expect(parseLevel('utr', '7.42')).toEqual({ value: 7.42 });
  expect(parseLevel('utr', '17')).toEqual({ error: 'UTR goes from 1.00 to 16.50.' });
  expect(parseLevel('wtn', '22.7')).toEqual({ value: 22.7 });
  expect(parseLevel('wtn', 'abc')).toHaveProperty('error');
});

test('unusable profiles from storage or the network fall back to empty', () => {
  expect(parsePlayer(undefined)).toEqual(EMPTY_PLAYER);
  expect(parsePlayer({ hand: 'both' })).toEqual(EMPTY_PLAYER);
  expect(parsePlayer({ hand: 'left', extra: 1 })).toEqual({ ...EMPTY_PLAYER, hand: 'left' });
});

test('string tension converts both ways', () => {
  expect(kgToUnit(24, 'lb')).toBe(52.9);
  expect(kgToUnit(unitToKg(55, 'lb'), 'lb')).toBe(55);
  expect(unitToKg(24, 'kg')).toBe(24);
});

test('hours on the strings count play from the restring date on', () => {
  const played = [{ at: '2026-12-01T10:00:00Z', seconds: 3600 }, { at: '2026-12-10T10:00:00Z', seconds: 5400 }];
  expect(hoursSinceStrung('2026-12-10', played)).toBe(1.5);
  expect(hoursSinceStrung(undefined, played)).toBeNull();
});
