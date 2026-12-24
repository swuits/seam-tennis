/**
 * Turns free speech ("my point", "their point, unforced error", "fault", "undo")
 * into scoring commands. Pure and forgiving: speech recognisers mishear a lot.
 */
import { PointOutcome, Side } from './types';

export type VoiceCommand =
  | { type: 'point'; winner: Side; outcome?: PointOutcome }
  | { type: 'fault' }
  | { type: 'let' }
  | { type: 'undo' }
  | { type: 'score' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'make' }
  | { type: 'miss' }
  | { type: 'notAPoint' };

export function normalise(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word / whole-phrase match on normalised text. */
export const hasPhrase = (text: string, phrases: readonly string[]): boolean =>
  phrases.some((p) => new RegExp(`(^| )${escape(p)}( |$)`).test(text));

const UNDO = ['undo', 'take back', 'take that back', 'go back', 'scratch that', 'oops'];
const SCORE = ['whats the score', 'what is the score', 'score please', 'score'];
const PAUSE = ['pause', 'stop listening'];
const RESUME = ['resume', 'start listening'];
/** Answers to "Who won the point?" when nobody did. Checked before "my point". */
const NOT_A_POINT = ['not a point', 'no point', 'nobody', 'no one', 'ignore', 'warm up', 'skip'];
const LET = ['let', 'play a let', 'replay the point', 'play two'];

const ME = ['my point', 'mine', 'point me', 'point to me', 'point for me', 'i won', 'i win', 'got it', 'me'];
const OPP = [
  'their point',
  'your point',
  'his point',
  'her point',
  'opponent',
  'point them',
  'point to them',
  'point opponent',
  'they won',
  'they win',
  'theirs',
  'yours',
  'lost it',
];

function common(text: string): VoiceCommand | null {
  if (hasPhrase(text, UNDO)) return { type: 'undo' };
  if (hasPhrase(text, SCORE)) return { type: 'score' };
  if (hasPhrase(text, PAUSE)) return { type: 'pause' };
  if (hasPhrase(text, RESUME)) return { type: 'resume' };
  return null;
}

export function outcomeFrom(text: string): PointOutcome | undefined {
  if (hasPhrase(text, ['double fault', 'double'])) return 'doubleFault';
  if (hasPhrase(text, ['ace'])) return 'ace';
  if (hasPhrase(text, ['service winner', 'unreturnable'])) return 'serviceWinner';
  if (hasPhrase(text, ['unforced', 'unforced error'])) return 'unforcedError';
  if (hasPhrase(text, ['forced', 'forced error'])) return 'forcedError';
  if (hasPhrase(text, ['winner'])) return 'winner';
  return undefined;
}

/** Parse a transcript while a match is in progress. Returns null when nothing actionable was heard. */
export function parseMatchCommand(raw: string, opponentName?: string): VoiceCommand | null {
  const text = normalise(raw);
  if (!text) return null;
  const shared = common(text);
  if (shared) return shared;
  if (hasPhrase(text, NOT_A_POINT)) return { type: 'notAPoint' };
  if (hasPhrase(text, LET)) return { type: 'let' };

  const opp = opponentName ? normalise(opponentName) : '';
  const outcome = outcomeFrom(text);
  // Opponent phrases first: "their point" must not be read as a generic "point".
  const oppHit = hasPhrase(text, OPP) || (opp.length > 1 && hasPhrase(text, [opp]));
  if (oppHit) return { type: 'point', winner: 'opp', outcome };
  if (hasPhrase(text, ME)) return { type: 'point', winner: 'me', outcome };
  if (hasPhrase(text, ['fault'])) return { type: 'fault' };
  return null;
}

/** Parse a transcript during a practice drill ("in", "make", "miss", "out", "undo"). */
export function parsePracticeCommand(raw: string): VoiceCommand | null {
  const text = normalise(raw);
  if (!text) return null;
  const shared = common(text);
  if (shared) return shared;
  if (hasPhrase(text, ['miss', 'missed', 'out', 'net', 'long', 'wide', 'fault', 'no'])) return { type: 'miss' };
  if (hasPhrase(text, ['make', 'made', 'in', 'good', 'yes', 'nice', 'hit'])) return { type: 'make' };
  return null;
}
