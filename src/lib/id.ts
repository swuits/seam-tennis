import * as Crypto from 'expo-crypto';

/** RFC 4122 v4 UUID; ids double as Supabase primary keys. */
export const newId = (): string => Crypto.randomUUID();

/** URL-safe random token for share links (32 hex chars = 128 bits). */
export const newShareToken = (): string => Crypto.randomUUID().replace(/-/g, '');
