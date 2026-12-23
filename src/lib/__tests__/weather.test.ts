jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getLastKnownPositionAsync: jest.fn(async () => ({ coords: { latitude: 51.434, longitude: -0.214 } })),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Low: 2 },
}));

// eslint-disable-next-line import/first
import { fetchConditions } from '@/lib/weather';

const body = { current: { time: 't', temperature_2m: 19, weather_code: 0, wind_speed_10m: 9, wind_direction_10m: 270 } };

test('fetches Open-Meteo for the current position', async () => {
  const fetcher = jest.fn(async () => ({ ok: true, json: async () => body })) as unknown as typeof fetch;
  const c = await fetchConditions(fetcher);
  expect(c).toMatchObject({ tempC: 19, windKmh: 9, windDeg: 270 });
  expect((fetcher as jest.Mock).mock.calls[0][0]).toContain('latitude=51.434');
});

test('any failure means no conditions, never a crash', async () => {
  expect(await fetchConditions((async () => ({ ok: false })) as unknown as typeof fetch)).toBeNull();
  expect(await fetchConditions((async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toBeNull();
  const loc = jest.requireMock('expo-location');
  loc.requestForegroundPermissionsAsync.mockResolvedValueOnce({ granted: false });
  expect(await fetchConditions(jest.fn() as unknown as typeof fetch)).toBeNull();
});
