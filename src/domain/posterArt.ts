/** What goes on a match's poster. The picture follows the surface; the match's id varies it. */
import { fitSize } from './letters';
import { replay, scoreLine } from './scoring';
import { SURFACES } from './lore';
import { Match } from './types';
import { dayName } from './when';

export type Artwork = 'clay' | 'hard' | 'grass' | 'indoor';

export interface PosterSpec {
  art: Artwork;
  /** Mirror the picture, tilt the racket (degrees) and nudge the ball, so no two look the same. */
  mirrored: boolean;
  tilt: number;
  shift: number;
  title: { text: string; size: number }[];
  score: { text: string; size: number };
  caption: string;
  /** Read out instead of the picture. */
  description: string;
}

export const POSTER = { width: 320, height: 452, margin: 18, band: 88 } as const;

const ART: Record<NonNullable<Match['surface']>, Artwork> = { clay: 'clay', hard: 'hard', grass: 'grass', indoor: 'indoor', carpet: 'indoor' };
const TITLE_TRACKING = -0.045;
const SCORE_TRACKING = -0.02;

const seedOf = (id: string): number => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

export type Result = 'won' | 'lost' | 'live' | 'unfinished';

export function resultOf(match: Pick<Match, 'format' | 'firstServer' | 'points' | 'status'>): Result {
  const { winner } = replay(match.format, match.firstServer, match.points).state;
  return winner === 'me' ? 'won' : winner === 'opp' ? 'lost' : match.status === 'live' ? 'live' : 'unfinished';
}

/** "7–6 2–6 6–2": set scores with proper dashes; the game in progress is left off. */
export function setLine(match: Pick<Match, 'format' | 'firstServer' | 'points'>): string {
  const { state } = replay(match.format, match.firstServer, match.points);
  return state.sets
    .filter((s, i) => s.winner || s.me + s.opp > 0 || (i === 0 && !s.isMatchTiebreak) || (s.isMatchTiebreak && (s.tiebreak?.me ?? 0) + (s.tiebreak?.opp ?? 0) > 0))
    .map((s) => (s.isMatchTiebreak ? `${s.tiebreak?.me ?? 0}–${s.tiebreak?.opp ?? 0}` : `${s.me}–${s.opp}`))
    .join(' ');
}

export function posterSpec(match: Match, now = new Date()): PosterSpec {
  const seed = seedOf(match.id);
  const room = POSTER.width - POSTER.margin * 2;
  const title = [`${match.myName} v`, match.opponentName].map((text) => ({ text, size: fitSize(text, 'SeamPoster', room, 48, TITLE_TRACKING) }));
  const line = match.points.length ? setLine(match) : 'First ball soon';
  const surface = match.surface ? SURFACES[match.surface].label : null;
  const day = dayName(match.createdAt, now);
  const result = resultOf(match);
  const said = { won: 'Won', lost: 'Lost', live: 'In progress', unfinished: 'Unfinished' }[result];
  return {
    art: match.surface ? ART[match.surface] : 'hard',
    mirrored: seed % 2 === 1,
    tilt: (Math.floor(seed / 2) % 15) - 7,
    shift: (Math.floor(seed / 30) % 25) - 12,
    title,
    score: { text: line, size: fitSize(line, 'SeamPosterNarrow', room, 34, SCORE_TRACKING) },
    caption: [match.location || surface, day].filter(Boolean).join(', '),
    description: `${said} against ${match.opponentName}, ${match.points.length ? scoreLine(replay(match.format, match.firstServer, match.points).state, match.format) : 'not started'}, ${day}${surface ? `, ${surface}` : ''}${match.video.length ? ', has video' : ''}`,
  };
}

export { SCORE_TRACKING, TITLE_TRACKING };
