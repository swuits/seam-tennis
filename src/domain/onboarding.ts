/** The first-run welcome: who sees it, and the match point it hands them. */
import { DEFAULT_FORMAT, MatchFormat, Point, Side } from './types';

export interface WelcomeInputs {
  settings: { onboarded: boolean };
  matches: Record<string, unknown>;
  sessions: Record<string, unknown>;
}

/** Only for someone who has never used Seam: an update must not send existing players back to it. */
export const needsWelcome = (s: WelcomeInputs): boolean =>
  !s.settings.onboarded && Object.keys(s.matches).length === 0 && Object.keys(s.sessions).length === 0;

export const PRACTICE_FORMAT: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 1 };
/** The opponent serves first, so "me" is serving for the match in game ten. */
export const PRACTICE_FIRST_SERVER: Side = 'opp';

const GAMES: Side[] = ['me', 'opp', 'me', 'opp', 'me', 'opp', 'me', 'opp', 'me'];
const LAST_GAME: Side[] = ['me', 'opp', 'me', 'opp', 'me'];

/** 5–4, 40–30, serving: one point from winning. Nothing here is ever saved. */
export const matchPoint = (): Point[] =>
  [...GAMES.flatMap((g) => [g, g, g, g]), ...LAST_GAME].map((winner, i) => ({ id: `practice-${i}`, winner }));
