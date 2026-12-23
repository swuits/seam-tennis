/**
 * Court conditions from Open-Meteo (free, no API key; https://open-meteo.com).
 * Wind matters more in tennis than almost any sport: it moves the toss, the lob and the
 * second serve. The read-outs below say what to expect, in coach language.
 */
import { z } from 'zod';
import { Conditions } from './types';

export const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';

export function weatherUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    wind_speed_unit: 'kmh',
  });
  return `${OPEN_METEO}?${q.toString()}`;
}

const Response = z.object({
  current: z.object({
    time: z.string(),
    temperature_2m: z.number(),
    relative_humidity_2m: z.number().optional(),
    weather_code: z.number(),
    wind_speed_10m: z.number(),
    wind_direction_10m: z.number(),
    wind_gusts_10m: z.number().optional(),
  }),
});

export function parseWeather(json: unknown): Conditions {
  const c = Response.parse(json).current;
  return {
    tempC: Math.round(c.temperature_2m),
    windKmh: Math.round(c.wind_speed_10m),
    windDeg: Math.round(c.wind_direction_10m),
    gustKmh: c.wind_gusts_10m === undefined ? undefined : Math.round(c.wind_gusts_10m),
    humidity: c.relative_humidity_2m === undefined ? undefined : Math.round(c.relative_humidity_2m),
    code: c.weather_code,
    at: c.time,
  };
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg: number): string => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** WMO code → a word. */
export function sky(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Storm';
}

/** Beaufort-ish bands, worded for a tennis player. */
export function windNote(c: Pick<Conditions, 'windKmh' | 'gustKmh'>): string {
  const w = Math.max(c.windKmh, (c.gustKmh ?? 0) * 0.7);
  if (w < 8) return 'Still air. Play your normal game.';
  if (w < 20) return 'Light breeze. Toss a little lower on serve.';
  if (w < 32) return 'Windy. Shorter toss, more margin, higher net clearance into it.';
  return 'Gale. Keep the ball low, play percentage tennis and let them miss.';
}

export function heatNote(tempC: number): string | null {
  if (tempC >= 32) return 'Hot: the ball flies and bounces higher. Drink at every changeover.';
  if (tempC <= 8) return 'Cold: the ball plays heavy and low. Warm up longer.';
  return null;
}

/** One line for match cards, e.g. "18° · Wind 14 km/h NE". */
export function conditionsLine(c: Conditions): string {
  return `${c.tempC}° · ${sky(c.code)} · Wind ${c.windKmh} km/h ${compass(c.windDeg)}`;
}
