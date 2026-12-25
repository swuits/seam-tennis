import { Racket, unitToKg } from '@/domain/player';

export interface RacketInput {
  name: string;
  strings: string;
  tension: string;
  strungOn: string;
}

const MIN_KG = 5;
const MAX_KG = 45;

/** A real calendar day that isn't in the future ("2026-02-30" is not one). */
function isPastDay(text: string, today: string): boolean {
  const d = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text && text <= today;
}

const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Read the racket form: a racket to save, or what to fix. */
export function readRacket(id: string, input: RacketInput, unit: 'kg' | 'lb', now: Date = new Date()): { racket: Racket } | { errors: Partial<Record<keyof RacketInput, string>> } {
  const name = input.name.trim();
  const strings = input.strings.trim();
  const tension = input.tension.trim().replace(',', '.');
  const strungOn = input.strungOn.trim();
  const kg = tension ? unitToKg(/^\d+(\.\d+)?$/.test(tension) ? Number(tension) : NaN, unit) : undefined;
  const errors = {
    ...(name ? {} : { name: 'Give the racket a name.' }),
    ...(kg === undefined || (kg >= MIN_KG && kg <= MAX_KG) ? {} : { tension: `Enter the tension in ${unit}, for example ${unit === 'kg' ? '23' : '52'}.` }),
    ...(!strungOn || isPastDay(strungOn, localDay(now)) ? {} : { strungOn: 'Enter a past date like 2026-11-30.' }),
  };
  if (Object.keys(errors).length) return { errors };
  return { racket: { id, name, ...(strings ? { strings } : {}), ...(kg === undefined ? {} : { tensionKg: kg }), ...(strungOn ? { strungOn } : {}) } };
}
