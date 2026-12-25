import { readRacket } from '@/features/profile/racketForm';

const NOW = new Date(2026, 11, 24, 12);
const form = { name: ' Blade ', strings: '', tension: '52', strungOn: '2026-12-24' };

test('reads a racket, storing tension in kilograms', () => {
  expect(readRacket('r', form, 'lb', NOW)).toEqual({ racket: { id: 'r', name: 'Blade', tensionKg: expect.closeTo(23.59, 2), strungOn: '2026-12-24' } });
  expect(readRacket('r', { ...form, tension: '23,5', strungOn: '' }, 'kg', NOW)).toEqual({ racket: { id: 'r', name: 'Blade', tensionKg: 23.5 } });
});

test.each([
  ['name', { name: ' ' }],
  ['tension', { tension: 'tight' }],
  ['tension', { tension: '520' }],
  ['strungOn', { strungOn: '2026-02-30' }],
  ['strungOn', { strungOn: '24/12/2026' }],
  ['strungOn', { strungOn: '2026-12-25' }],
])('explains a wrong %s', (field, patch) => {
  expect(readRacket('r', { ...form, ...patch }, 'lb', NOW)).toEqual({ errors: { [field]: expect.any(String) } });
});
