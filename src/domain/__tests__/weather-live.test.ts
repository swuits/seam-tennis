import { liveScoreProps, shortName } from '@/domain/liveScore';
import { compass, conditionsLine, heatNote, parseWeather, sky, weatherUrl, windNote } from '@/domain/weather';
import { DEFAULT_FORMAT, Point, Side } from '@/domain/types';

const pts = (seq: string): Point[] => [...seq].map((c, i) => ({ id: `p${i}`, winner: (c === 'm' ? 'me' : 'opp') as Side }));
const base = { format: DEFAULT_FORMAT, firstServer: 'me' as Side, myName: 'Austin', opponentName: 'Carlos Alcaraz Garfia' };

describe('weather', () => {
  const sample = { current: { time: '2026-12-23T15:00', temperature_2m: 17.6, relative_humidity_2m: 61, weather_code: 2, wind_speed_10m: 21.4, wind_direction_10m: 225, wind_gusts_10m: 38 } };

  test('url asks only for current conditions, no key', () => {
    const u = weatherUrl(37.7749, -122.4194);
    expect(u).toContain('latitude=37.775');
    expect(u).toContain('current=temperature_2m');
    expect(u).not.toMatch(/key|apikey/i);
  });

  test('parses and rounds; rejects junk', () => {
    expect(parseWeather(sample)).toEqual({ tempC: 18, windKmh: 21, windDeg: 225, gustKmh: 38, humidity: 61, code: 2, at: '2026-12-23T15:00' });
    expect(() => parseWeather({ nope: 1 })).toThrow();
  });

  test('read-outs', () => {
    expect(compass(225)).toBe('SW');
    expect(compass(-10)).toBe('N');
    expect(sky(0)).toBe('Clear');
    expect(sky(63)).toBe('Rain');
    expect(sky(95)).toBe('Storm');
    expect(windNote({ windKmh: 3 })).toMatch(/Still/);
    expect(windNote({ windKmh: 12 })).toMatch(/breeze/);
    expect(windNote({ windKmh: 15, gustKmh: 40 })).toMatch(/Windy/);
    expect(windNote({ windKmh: 40 })).toMatch(/Gale/);
    expect(heatNote(34)).toMatch(/Hot/);
    expect(heatNote(5)).toMatch(/Cold/);
    expect(heatNote(20)).toBeNull();
    expect(conditionsLine(parseWeather(sample))).toBe('18° · Partly cloudy · Wind 21 km/h SW');
  });
});

describe('live score summary', () => {
  test('start of match', () => {
    expect(liveScoreProps({ ...base, points: [] })).toEqual({ me: 'Austin', opp: 'Carlos G.', sets: '0-0', game: '0-0', meServing: true, status: 'Set 1' });
  });

  test('deuce, break point, set point and finished', () => {
    expect(liveScoreProps({ ...base, points: pts('mmmooo') }).game).toBe('Deuce');
    // Opponent serving game 2 after I hold: 0-40 on their serve is a break point for me.
    expect(liveScoreProps({ ...base, points: pts('mmmm' + 'mmm') })).toMatchObject({ status: 'Break point', meServing: false, sets: '1-0' });
    const toFiveLove = 'mmmm'.repeat(5);
    expect(liveScoreProps({ ...base, points: pts(toFiveLove + 'mmm') }).status).toBe('Set point');
    const won = liveScoreProps({ ...base, points: pts('mmmm'.repeat(12)) });
    expect(won).toMatchObject({ status: 'Game, set and match', game: '—', sets: '6-0 6-0' });
  });
});

test('short names', () => {
  expect(shortName('Dad')).toBe('Dad');
  expect(shortName('Bartholomewsworth-Smythe')).toBe('Bartholomewsw…');
});
