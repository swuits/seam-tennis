/** The match formats offered when starting or importing a match. */
import { DEFAULT_FORMAT, FinalSetRule, MatchFormat } from './types';

export type Preset = 'standard' | 'matchTb' | 'oneSet' | 'short' | 'bestOf5';

export const PRESETS: Record<Preset, { label: string; format: MatchFormat }> = {
  standard: { label: 'Best of 3', format: DEFAULT_FORMAT },
  matchTb: { label: '2 sets + match TB', format: { ...DEFAULT_FORMAT, finalSet: 'matchTiebreak' } },
  oneSet: { label: 'One set', format: { ...DEFAULT_FORMAT, bestOf: 1 } },
  short: { label: 'Short sets (4)', format: { ...DEFAULT_FORMAT, gamesPerSet: 4, finalSet: 'matchTiebreak' } },
  bestOf5: { label: 'Best of 5', format: { ...DEFAULT_FORMAT, bestOf: 5 } },
};

/** A preset with the no-ad and deciding-set choices applied (a match-tiebreak preset keeps its decider). */
export function buildFormat(preset: Preset, noAd: boolean, finalSet: FinalSetRule): MatchFormat {
  const base = PRESETS[preset].format;
  return { ...base, noAd, finalSet: base.finalSet === 'matchTiebreak' ? 'matchTiebreak' : finalSet };
}
