import { courtPaint, courtPalette, CourtSurface, highContrast, light, Mode, Palette, paperPalette, poster } from '../tokens';

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const SURFACES: CourtSurface[] = ['hard', 'clay', 'grass', 'indoor', 'carpet'];
const PAIRS: [keyof Palette, keyof Palette][] = [
  ['text', 'bg'], ['text', 'surface'], ['text', 'surfaceAlt'], ['textMuted', 'bg'], ['textMuted', 'surface'], ['textMuted', 'surfaceAlt'],
  ['onPrimary', 'primary'], ['onSelected', 'selected'], ['onBall', 'ball'], ['onMe', 'me'], ['onOpp', 'opp'], ['onInk', 'ink'],
  ['danger', 'bg'], ['danger', 'surfaceAlt'], ['success', 'surfaceAlt'],
];
const palettes: [string, Palette, number][] = [
  ['light', light, 4.5],
  ['high contrast', highContrast, 7],
  ...SURFACES.flatMap((s) => (['light', 'dark'] as Mode[]).map((m): [string, Palette, number] => [`${s} court, ${m}`, courtPalette(s, m), 4.5])),
  ...SURFACES.map((s): [string, Palette, number] => [`paper on ${s}`, paperPalette(s, 'light'), 4.5]),
];

test.each(palettes)('%s: every text colour is readable on every background it is used on', (_name, p, least) => {
  const failures = PAIRS.map(([a, b]) => [a, b, Math.round(ratio(p[a], p[b]) * 100) / 100] as const).filter(([, , r]) => r < least);
  expect(failures).toEqual([]);
  // Headline accents are large type, and outlines are controls: 3:1.
  expect(ratio(p.accent, p.bg)).toBeGreaterThanOrEqual(3);
  expect(ratio(p.outline, p.bg)).toBeGreaterThanOrEqual(3);
});

test.each(SURFACES)('%s: white writing reads on every shade of the court, by day and by night', (s) => {
  for (const mode of ['light', 'dark', 'highContrast'] as Mode[]) {
    const c = courtPaint(s, mode);
    for (const shade of [c.in, c.out, c.deep]) expect(ratio(c.line, shade)).toBeGreaterThanOrEqual(4.5);
  }
});

test.each(SURFACES)('%s: the accent is the court you picked', (s) => {
  const c = courtPaint(s, 'light');
  expect(courtPalette(s, 'light')).toMatchObject({ bg: c.out, onPrimary: c.out });
  expect(paperPalette(s, 'light')).toMatchObject({ primary: c.out, accent: c.in });
});

test('posters: titles and rival cards read on their inks', () => {
  expect(ratio(poster.white, poster.red)).toBeGreaterThanOrEqual(3); // 48 pt black letters
  for (const ink of [poster.sun, poster.sky, poster.pink]) expect(ratio(poster.ink, ink)).toBeGreaterThanOrEqual(7);
  expect(ratio(poster.white, poster.blue)).toBeGreaterThanOrEqual(4.5);
});
