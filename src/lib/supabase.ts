import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;

/** True when the build has Supabase configured. Without it Seam runs fully offline. */
export const isCloudEnabled = Boolean(url && key);

export const supabase: SupabaseClient | null = isCloudEnabled
  ? createClient(url as string, key as string, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Cloud sync is not configured for this build.');
  return supabase;
}

/** Base URL of the Seam web deployment, used for share links and the detection API. */
export const webBaseUrl = (): string => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return process.env.EXPO_PUBLIC_WEB_URL ?? 'https://seam-tennis.vercel.app';
};
