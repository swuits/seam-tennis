/**
 * Logs the weather on court when a match starts. Asks for location once ("when in use"),
 * uses a coarse fix, and never blocks scoring: any failure (denied, offline, web without
 * geolocation) simply leaves the match without conditions.
 */
import { Platform } from 'react-native';
import { parseWeather, weatherUrl } from '@/domain/weather';
import { Conditions } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

async function coords(): Promise<{ lat: number; lon: number } | null> {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => resolve(null),
        { maximumAge: 30 * 60_000, timeout: 8000, enableHighAccuracy: false },
      );
    });
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Location = require('expo-location') as typeof import('expo-location');
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) return null;
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 });
  const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }));
  return { lat: pos.coords.latitude, lon: pos.coords.longitude };
}

export async function fetchConditions(fetcher: typeof fetch = fetch): Promise<Conditions | null> {
  try {
    const c = await coords();
    if (!c) return null;
    const res = await fetcher(weatherUrl(c.lat, c.lon));
    if (!res.ok) return null;
    return parseWeather(await res.json());
  } catch {
    return null;
  }
}

/** Fire-and-forget: attaches conditions to the match when they arrive. */
export function logConditions(matchId: string): void {
  if (!useAppStore.getState().settings.logWeather) return;
  fetchConditions().then((conditions) => {
    if (conditions) useAppStore.getState().mutateMatch(matchId, (m) => ({ ...m, conditions }));
  });
}
