/**
 * The "Who won the point?" questions waiting for an answer.
 *
 * Players answer when they can: at the fence, a point or two later. So questions queue instead of
 * replacing each other, oldest first, because the score only makes sense in order.
 */
import { applyPoint, gameDisplay, ScoreState } from '../scoring';
import { MatchFormat, Side } from '../types';
import { DetectedPoint } from './points';

/** A finished rally, with what was known about it at the time. */
export interface Question extends DetectedPoint {
  /** "Fault" was called before this rally. */
  secondServe?: boolean;
}

export interface PromptQueue {
  readonly waiting: readonly Question[];
  /** Epoch ms of the last answer, to tell a double tap from a second answer. */
  readonly answeredAt: number;
  /** Epoch ms when the current question was (first) asked. */
  readonly askedAt: number;
  readonly reminded: boolean;
}

export const EMPTY_QUEUE: PromptQueue = { waiting: [], answeredAt: 0, askedAt: 0, reminded: false };

/** More than this unanswered means nobody is answering: keep the latest, let the video sort out the rest. */
const MAX_WAITING = 4;
/** Taps this soon after an answer are the same finger. */
const DOUBLE_TAP_MS = 450;
const REMIND_AFTER_MS = 12_000;

export function ask(q: PromptQueue, point: Question, now: number): PromptQueue {
  const waiting = [...q.waiting, point].slice(-MAX_WAITING);
  return waiting[0] === q.waiting[0] ? { ...q, waiting } : { ...q, waiting, askedAt: now, reminded: false };
}

/** Remove the current question: it was answered, or it wasn't a point. */
export const answer = (q: PromptQueue, now: number): PromptQueue => ({ waiting: q.waiting.slice(1), answeredAt: now, askedAt: now, reminded: false });

/** A let or a replay is about the rally that just ended, never about an older unanswered point. */
const JUST_ENDED_SEC = 12;

export function dropReplayed(q: PromptQueue, clock: number, now: number): PromptQueue {
  const last = q.waiting[q.waiting.length - 1];
  if (!last || clock - last.endT > JUST_ENDED_SEC) return q;
  return q.waiting.length === 1 ? answer(q, now) : { ...q, waiting: q.waiting.slice(0, -1) };
}

export const isDoubleTap = (q: PromptQueue, now: number): boolean => now - q.answeredAt < DOUBLE_TAP_MS;

export const needsReminder = (q: PromptQueue, now: number): boolean => q.waiting.length > 0 && !q.reminded && now - q.askedAt >= REMIND_AFTER_MS;

export const remind = (q: PromptQueue): PromptQueue => ({ ...q, reminded: true });

/** What the score becomes if `side` won the point: "30–15", "Deuce", "Game". Mine is always first. */
export function scoreAfter(state: ScoreState, format: MatchFormat, side: Side): string {
  const next = applyPoint(state, format, side);
  if (next.lastEvent === 'match') return 'Match';
  if (next.lastEvent === 'set') return 'Set';
  if (next.lastEvent === 'game') return 'Game';
  const { me, opp, call } = gameDisplay(next, format);
  return call && call !== 'Advantage' ? call : `${me}–${opp}`;
}
