/**
 * Tennis lore: the small, true details players recognise.
 *
 * - "New balls, please": under the ITF Rules of Tennis (Appendix: ball change), balls are
 *   usually changed after the first 7 games (the warm-up counts as two games of wear), then
 *   every 9 games. A tiebreak counts as one game, but balls are never changed at the start
 *   of a tiebreak: the change waits until the start of the next set's second game.
 * - Stamps: set and match feats with their dressing-room names (bagel, breadstick, golden set).
 * - Surfaces: each has its own colour and character.
 */
import { MatchFormat, Point, Side, Match, otherSide } from './types';
import { replay, ScoreState } from './scoring';

/* ------------------------------------------------------------------ New balls */

export interface BallChangeRule {
  /** Games after which the first change happens (7 when the warm-up counts as 2). */
  first: number;
  /** Games between later changes. */
  every: number;
}

export const ITF_BALL_CHANGE: BallChangeRule = { first: 7, every: 9 };

const gamesPlayed = (s: ScoreState): number => s.sets.reduce((n, set) => n + (set.isMatchTiebreak ? 0 : set.me + set.opp), 0);

/** Game counts (1-based, across the match) after which new balls come out. */
export function isBallChangeGame(gamesSoFar: number, rule: BallChangeRule = ITF_BALL_CHANGE): boolean {
  if (gamesSoFar < rule.first) return false;
  return (gamesSoFar - rule.first) % rule.every === 0;
}

/**
 * Indexes of points after which the umpire would call "New balls, please". A change due
 * just before a tiebreak (or a match tiebreak) is postponed to the end of the next game.
 */
export function ballChangePoints(format: MatchFormat, firstServer: Side, points: readonly Point[], rule: BallChangeRule = ITF_BALL_CHANGE): number[] {
  const { history } = replay(format, firstServer, points);
  const out: number[] = [];
  let pending = false;
  history.forEach((state, i) => {
    if (state.lastEvent !== 'game' && state.lastEvent !== 'set') return;
    if (state.winner) return;
    const played = gamesPlayed(state);
    if (isBallChangeGame(played, rule)) pending = true;
    if (pending && !state.inTiebreak) {
      out.push(i);
      pending = false;
    }
  });
  return out;
}

/* ------------------------------------------------------------------ Stamps */

export type StampId =
  | 'bagel'
  | 'breadstick'
  | 'doubleBagel'
  | 'goldenSet'
  | 'loveHold'
  | 'tiebreakWon'
  | 'comeback'
  | 'savedMatchPoint'
  | 'acesFive'
  | 'clay'
  | 'grass'
  | 'hard'
  | 'indoor'
  | 'careerSlam';

export interface StampInfo {
  id: StampId;
  name: string;
  /** One-line explanation, written like a commentator would say it. */
  detail: string;
  /** Short mark printed inside the stamp. */
  mark: string;
  tone: 'ball' | 'clay' | 'grass' | 'hard' | 'ink';
}

export const STAMPS: Record<StampId, StampInfo> = {
  bagel: { id: 'bagel', name: 'Bagel', detail: 'Won a set 6–0.', mark: '6–0', tone: 'ball' },
  breadstick: { id: 'breadstick', name: 'Breadstick', detail: 'Won a set 6–1.', mark: '6–1', tone: 'ball' },
  doubleBagel: { id: 'doubleBagel', name: 'Double bagel', detail: 'Won the match without dropping a game.', mark: '0·0', tone: 'ink' },
  goldenSet: { id: 'goldenSet', name: 'Golden set', detail: 'Won a set without losing a single point. Rarer than a perfect game in baseball.', mark: '24–0', tone: 'ink' },
  loveHold: { id: 'loveHold', name: 'Love hold', detail: 'Held serve without dropping a point.', mark: '40–0', tone: 'ball' },
  tiebreakWon: { id: 'tiebreakWon', name: 'Breaker', detail: 'Won a tiebreak.', mark: '7–6', tone: 'hard' },
  comeback: { id: 'comeback', name: 'Comeback', detail: 'Lost the first set and won the match.', mark: '0–1→', tone: 'clay' },
  savedMatchPoint: { id: 'savedMatchPoint', name: 'Escape artist', detail: 'Saved a match point and won anyway.', mark: 'MP', tone: 'ink' },
  acesFive: { id: 'acesFive', name: 'Ace parade', detail: 'Five or more aces in a match.', mark: 'A×5', tone: 'ball' },
  clay: { id: 'clay', name: 'Terre battue', detail: 'Won a match on clay.', mark: 'CLAY', tone: 'clay' },
  grass: { id: 'grass', name: 'Lawn', detail: 'Won a match on grass.', mark: 'GRASS', tone: 'grass' },
  hard: { id: 'hard', name: 'Hard court', detail: 'Won a match on a hard court.', mark: 'HARD', tone: 'hard' },
  indoor: { id: 'indoor', name: 'Under the roof', detail: 'Won a match indoors.', mark: 'INDOOR', tone: 'ink' },
  careerSlam: { id: 'careerSlam', name: 'Career Slam', detail: 'Won on clay, grass and hard courts.', mark: 'SLAM', tone: 'ink' },
};

/** Stamps earned in a single match, in the order they'd be announced. */
export function matchStamps(match: Pick<Match, 'format' | 'firstServer' | 'points' | 'surface'>): StampId[] {
  const { state, contexts, history } = replay(match.format, match.firstServer, match.points);
  const out = new Set<StampId>();
  const me: Side = 'me';

  // Set feats.
  state.sets.forEach((set) => {
    if (set.winner !== me || set.isMatchTiebreak) return;
    if (set.opp === 0 && set.me >= 6) out.add('bagel');
    if (set.opp === 1 && set.me >= 6) out.add('breadstick');
    if (set.tiebreak) out.add('tiebreakWon');
  });
  if (state.winner === me && state.sets.every((s) => s.isMatchTiebreak || s.opp === 0)) out.add('doubleBagel');

  // Golden set: every point of a won set went my way.
  let setStart = 0;
  contexts.forEach((ctx, i) => {
    const s = history[i];
    if (s.lastEvent === 'set' || s.lastEvent === 'match') {
      const pts = match.points.slice(setStart, i + 1);
      if (s.lastEventWinner === me && pts.length >= 24 && pts.every((p) => p.winner === me)) out.add('goldenSet');
      setStart = i + 1;
    }
  });

  // Love hold: a service game of mine won 4–0 (not a tiebreak).
  let gameStart = 0;
  contexts.forEach((ctx, i) => {
    const s = history[i];
    if (s.lastEvent === 'point') return;
    const pts = match.points.slice(gameStart, i + 1);
    if (!ctx.inTiebreak && ctx.server === me && s.lastEventWinner === me && pts.length === 4 && pts.every((p) => p.winner === me)) out.add('loveHold');
    gameStart = i + 1;
  });

  if (state.winner === me) {
    if (state.sets[0]?.winner === otherSide(me)) out.add('comeback');
    if (contexts.some((c) => c.matchPointFor === 'opp')) out.add('savedMatchPoint');
    if (match.surface === 'clay') out.add('clay');
    if (match.surface === 'grass') out.add('grass');
    if (match.surface === 'hard') out.add('hard');
    if (match.surface === 'indoor' || match.surface === 'carpet') out.add('indoor');
  }
  const aces = contexts.filter((c) => c.server === me && match.points[c.index].outcome === 'ace' && match.points[c.index].winner === me).length;
  if (aces >= 5) out.add('acesFive');
  return [...out];
}

export interface StampCount {
  id: StampId;
  count: number;
  /** ISO date first earned. */
  first: string;
}

/** Every stamp across a career, with how often and when first earned. Adds the Career Slam. */
export function careerStamps(matches: readonly Match[]): StampCount[] {
  const byId = new Map<StampId, StampCount>();
  [...matches]
    .filter((m) => m.status !== 'live')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .forEach((m) => {
      matchStamps(m).forEach((id) => {
        const prev = byId.get(id);
        byId.set(id, prev ? { ...prev, count: prev.count + 1 } : { id, count: 1, first: m.createdAt });
      });
    });
  const slam = (['clay', 'grass', 'hard'] as const).map((s) => byId.get(s));
  if (slam.every(Boolean)) {
    const first = slam.map((s) => (s as StampCount).first).sort().at(-1) as string;
    byId.set('careerSlam', { id: 'careerSlam', count: 1, first });
  }
  return [...byId.values()];
}

/* ------------------------------------------------------------------ Surfaces */

export type Surface = NonNullable<Match['surface']>;

export const SURFACES: Record<Surface, { label: string; color: string; note: string }> = {
  clay: { label: 'Clay', color: '#C4622D', note: 'Slow, high bounce. Points are earned, not given.' },
  grass: { label: 'Grass', color: '#3E7B3A', note: 'Fast, low skid. Serve and volley lives here.' },
  hard: { label: 'Hard', color: '#2E5EAA', note: 'True bounce. The great equaliser.' },
  indoor: { label: 'Indoor', color: '#5A5F69', note: 'No wind, no sun, no excuses.' },
  carpet: { label: 'Carpet', color: '#7A4E8C', note: 'Rare now, lightning quick.' },
};

/* ------------------------------------------------------------------ Umpire voice */

/** Microcopy in the chair umpire's register. Deterministic choice so screens don't flicker. */
export const UMPIRE = {
  quiet: 'Quiet, please.',
  newBalls: 'New balls, please.',
  time: 'Time.',
  warmUp: 'Five minutes’ warm-up.',
  play: 'Play.',
  let: 'Let. First service.',
  correction: 'Correction.',
  challenge: 'Challenge.',
  thankYou: 'Thank you.',
} as const;

const GREETINGS = ['Good morning', 'Good afternoon', 'Good evening'] as const;

export function greeting(date = new Date()): string {
  const h = date.getHours();
  return h < 12 ? GREETINGS[0] : h < 18 ? GREETINGS[1] : GREETINGS[2];
}

/** The umpire's announcement of a finished set or match result, e.g. "Game, set and match". */
export function resultCall(event: 'game' | 'set' | 'match'): string {
  return event === 'match' ? 'Game, set and match.' : event === 'set' ? 'Game and set.' : 'Game.';
}

/* ------------------------------------------------------------------ Notes from the chair */

/** True, checkable bits of tennis history, one per day on the home screen. */
export const CHAIR_NOTES = [
  'The longest match ever played: Isner d. Mahut, Wimbledon 2010. 11 hours 5 minutes over three days; the final set finished 70–68.',
  'Balls are changed after the first 7 games, then every 9. The warm-up counts as two games of wear.',
  'Wimbledon switched from white balls to yellow in 1986.',
  'The US Open was the first Grand Slam to play tiebreaks, in 1970.',
  'Hawk-Eye line calling made its tour debut at the 2006 Miami Open.',
  'Only one golden set has been played at a Grand Slam in the Open era: Yaroslava Shvedova, Wimbledon 2012. 24 points, 24 won.',
  'One theory for "love": l’œuf, French for egg, the shape of a zero.',
  'One theory for 15–30–40: a clock face moved a quarter each point, and 45 was shortened to 40.',
  'No-ad scoring’s deciding point lets the receiver choose the side to receive on.',
] as const;

export function chairNote(date = new Date()): string {
  const day = Math.floor(date.getTime() / 86_400_000);
  return CHAIR_NOTES[((day % CHAIR_NOTES.length) + CHAIR_NOTES.length) % CHAIR_NOTES.length];
}
