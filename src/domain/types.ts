/**
 * Core domain types for Seam. Everything here is plain, serialisable data so it
 * can live in local storage, sync to Supabase as JSON and be unit tested.
 */

export type Side = 'me' | 'opp';

export const otherSide = (side: Side): Side => (side === 'me' ? 'opp' : 'me');

export type FinalSetRule = 'advantage' | 'tiebreak' | 'matchTiebreak';

export interface MatchFormat {
  /** Best of 1, 3 or 5 sets. */
  bestOf: 1 | 3 | 5;
  /** Games needed to win a set (6 standard, 4 for short sets). */
  gamesPerSet: number;
  /** No-ad scoring: a single deciding point at deuce. */
  noAd: boolean;
  /** Points needed to win a regular tiebreak. */
  tiebreakPoints: number;
  /** How the deciding set is played. */
  finalSet: FinalSetRule;
  /** Points needed to win a match tiebreak (usually 10). */
  matchTiebreakPoints: number;
}

export const DEFAULT_FORMAT: MatchFormat = {
  bestOf: 3,
  gamesPerSet: 6,
  noAd: false,
  tiebreakPoints: 7,
  finalSet: 'tiebreak',
  matchTiebreakPoints: 10,
};

export type ServeResult = 'first' | 'second' | 'double';

export type PointOutcome =
  | 'ace'
  | 'serviceWinner'
  | 'doubleFault'
  | 'winner'
  | 'unforcedError'
  | 'forcedError'
  | 'other';

export type Stroke = 'serve' | 'return' | 'forehand' | 'backhand' | 'volley' | 'overhead' | 'dropShot' | 'lob';

/** A single played point. The match score is always derived by replaying these. */
export interface Point {
  id: string;
  winner: Side;
  /** Seconds from the start of the recording when the point began (optional without video). */
  startT?: number;
  /** Seconds from the start of the recording when the point ended. */
  endT?: number;
  serve?: ServeResult;
  outcome?: PointOutcome;
  /** Stroke that ended the point (by whoever hit the last ball). */
  stroke?: Stroke;
  rallyLength?: number;
  /** True when the point boundaries were proposed by the automatic point detector. */
  autoDetected?: boolean;
  /** Set when Seam Vision decided the winner: how, and how sure it was (0..1). */
  auto?: { method: string; confidence: number };
  note?: string;
}

export type MatchStatus = 'live' | 'finished' | 'abandoned';

export interface Opponent {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
}

/** Your choice about a cloud backup of the video: keep one, or don't. Unset: never asked. */
export type CloudCopy = 'keep' | 'none';

export interface VideoSegment {
  /** Index in the recording, 0-based. */
  index: number;
  /** Local URI (file:// on native, idb:// key on web). */
  uri: string;
  /** Offset of this segment from the start of the recording, seconds. */
  offset: number;
  /** Duration in seconds once known. */
  duration?: number;
  /** Frames per second it was recorded at, when known. Over 60 can be played as slow motion. */
  fps?: number;
  /** Storage path in Supabase once uploaded. */
  remotePath?: string;
  /** When `remotePath` was last set or cleared, so sync knows which device is right. */
  cloudAt?: string;
}

export interface Comment {
  id: string;
  /** Video time the comment is pinned to, seconds. */
  t: number;
  author: string;
  body: string;
  createdAt: string;
}

export interface Match {
  id: string;
  kind: 'singles' | 'doubles';
  myName: string;
  opponentId?: string;
  opponentName: string;
  format: MatchFormat;
  firstServer: Side;
  points: Point[];
  status: MatchStatus;
  createdAt: string;
  updatedAt: string;
  location?: string;
  surface?: 'hard' | 'clay' | 'grass' | 'carpet' | 'indoor';
  video: VideoSegment[];
  comments: Comment[];
  shareToken?: string;
  /** Share links switched off; sync never brings them back. */
  revokedTokens?: string[];
  cloudCopy?: CloudCopy;
  /** A small copy for share links (just the points), stored as coach-<n>.mp4. Empty once removed. */
  coachCopy?: { offset: number; duration: number }[];
  /** Epoch ms of t=0 on the recording clock; persisted so a restart mid-match keeps timestamps aligned. */
  clockStartMs?: number;
  /** Weather on court when the match started (Open-Meteo), if location was allowed. */
  conditions?: Conditions;
  /** "imported": a recording added after the fact and scored by Seam Vision. */
  source?: 'imported';
}

export interface Conditions {
  tempC: number;
  windKmh: number;
  /** Direction the wind blows FROM, degrees. */
  windDeg: number;
  gustKmh?: number;
  humidity?: number;
  /** WMO weather code. */
  code: number;
  at: string;
}

export type DrillKind = 'serve' | 'return' | 'groundstroke' | 'volley' | 'overhead' | 'rally' | 'custom';

export interface DrillAttempt {
  ok: boolean;
  t?: number;
}

export interface Drill {
  id: string;
  name: string;
  kind: DrillKind;
  /** Target success rate 0..1, optional. */
  target?: number;
  attempts: DrillAttempt[];
}

export interface PracticeSession {
  id: string;
  title: string;
  startedAt: string;
  endedAt?: string;
  drills: Drill[];
  notes?: string;
  video: VideoSegment[];
  updatedAt: string;
  clockStartMs?: number;
  cloudCopy?: CloudCopy;
}

export interface Goals {
  /** Minutes on court per week. */
  weeklyMinutes: number;
  /** Target first serve percentage 0..1. */
  firstServePct: number;
  /** Matches per week. */
  weeklyMatches: number;
}

export const DEFAULT_GOALS: Goals = { weeklyMinutes: 180, firstServePct: 0.6, weeklyMatches: 1 };
