/**
 * The player's own profile: hand, level and equipment. Synced as one small document.
 */
import { z } from 'zod';

export const LEVEL_SYSTEMS = {
  ntrp: { label: 'NTRP', min: 1, max: 7, step: 0.5, hint: '1.0 to 7.0' },
  utr: { label: 'UTR', min: 1, max: 16.5, step: 0.01, hint: '1.00 to 16.50' },
  wtn: { label: 'WTN', min: 1, max: 40, step: 0.1, hint: '40.0 (new) to 1.0 (pro)' },
} as const;
export type LevelSystem = keyof typeof LEVEL_SYSTEMS;

const text = (max: number) => z.string().trim().max(max);

const racketSchema = z.object({
  id: z.string().min(1).max(64),
  name: text(80).min(1),
  strings: text(80).optional(),
  /** Always kilograms; shown in the unit the player prefers. */
  tensionKg: z.number().min(5).max(45).optional(),
  /** Date of the last restring, YYYY-MM-DD. */
  strungOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type Racket = z.infer<typeof racketSchema>;

export const playerSchema = z.object({
  hand: z.enum(['right', 'left']).optional(),
  backhand: z.enum(['one', 'two']).optional(),
  level: z.object({ system: z.enum(['ntrp', 'utr', 'wtn']), value: z.number() }).optional(),
  rackets: z.array(racketSchema).max(12).default([]),
  tensionUnit: z.enum(['kg', 'lb']).default('lb'),
});
export type PlayerProfile = z.infer<typeof playerSchema>;

export const EMPTY_PLAYER: PlayerProfile = { rackets: [], tensionUnit: 'lb' };

/** Read a profile from storage or the network: anything unusable falls back to empty. */
export function parsePlayer(raw: unknown): PlayerProfile {
  const parsed = playerSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : EMPTY_PLAYER;
}

/** "4.5" → level, or an explanation of what's allowed. Accepts a decimal comma. */
export function parseLevel(system: LevelSystem, input: string): { value: number } | { error: string } {
  const spec = LEVEL_SYSTEMS[system];
  const clean = input.trim().replace(',', '.');
  const value = /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : NaN;
  if (!(value >= spec.min && value <= spec.max)) return { error: `${spec.label} goes from ${spec.hint}.` };
  const steps = value / spec.step;
  if (Math.abs(steps - Math.round(steps)) > 1e-6) return { error: `${spec.label} moves in steps of ${spec.step}.` };
  return { value };
}

const LB_PER_KG = 2.20462;
const round1 = (n: number): number => Math.round(n * 10) / 10;
export const kgToUnit = (kg: number, unit: 'kg' | 'lb'): number => round1(unit === 'kg' ? kg : kg * LB_PER_KG);
export const unitToKg = (v: number, unit: 'kg' | 'lb'): number => (unit === 'kg' ? v : v / LB_PER_KG);

/** Rule of thumb: restring as many times a year as you play per week; strings go dead with time on court. */
export const RESTRING_HOURS = 20;

/** Hours on court since the racket was strung (assumes it is the one being used). */
export function hoursSinceStrung(strungOn: string | undefined, played: readonly { at: string; seconds: number }[]): number | null {
  if (!strungOn) return null;
  return played.filter((p) => p.at.slice(0, 10) >= strungOn).reduce((s, p) => s + p.seconds, 0) / 3600;
}
