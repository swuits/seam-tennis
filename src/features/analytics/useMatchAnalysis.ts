/** Everything the analysis screens need about a match, worked out once per change. */
import { useMemo } from 'react';
import { Evidence, isReliable, matchEvidence, sumEvidence } from '@/domain/analytics/evidence';
import { findInsights, Insight } from '@/domain/analytics/insights';
import { matchShots, MatchShots } from '@/domain/analytics/shots';
import { findTrends, Trend } from '@/domain/analytics/trends';
import { Goals, Match } from '@/domain/types';
import { VisionEntry, useAppStore } from '@/store/useAppStore';

export interface MatchAnalysis {
  evidence: Evidence;
  insights: Insight[];
  /** Null when the match has no video analysis. */
  video: MatchShots | null;
}

const videoOf = (match: Match, entry: VisionEntry | undefined): MatchShots | null => (entry?.result ? matchShots(match, entry.result) : null);

export function analyseOne(match: Match, entry: VisionEntry | undefined, goals: Goals): MatchAnalysis {
  const video = videoOf(match, entry);
  const evidence = matchEvidence(match, video);
  return { evidence, video, insights: findInsights(evidence, { firstServeGoal: goals.firstServePct, opponent: match.opponentName }) };
}

export function useMatchAnalysis(match: Match | undefined): MatchAnalysis | null {
  const entry = useAppStore((s) => (match ? s.vision[match.id] : undefined));
  const goals = useAppStore((s) => s.goals);
  return useMemo(() => (match ? analyseOne(match, entry, goals) : null), [match, entry, goals]);
}

export interface GameAnalysis {
  /** Matches used: scored, singles, and not full of unchecked guesses. */
  used: number;
  insights: Insight[];
  trends: Trend[];
  /** Every usable match added up. */
  career: Evidence | null;
}

/** Takeaways use your latest matches only, so advice you have already acted on fades out. */
const TAKEAWAY_MATCHES = 10;
const MIN_POINTS = 24;

export function analyseGame(matches: readonly Match[], vision: Record<string, VisionEntry>, goals: Goals, opponent = 'your opponents'): GameAnalysis {
  const usable = matches
    .filter((m) => m.status !== 'live' && m.kind === 'singles' && m.points.length >= MIN_POINTS)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => matchEvidence(m, videoOf(m, vision[m.id])))
    .filter(isReliable);
  const recent = sumEvidence(usable.slice(-TAKEAWAY_MATCHES));
  return {
    used: usable.length,
    career: sumEvidence(usable),
    insights: recent ? findInsights(recent, { firstServeGoal: goals.firstServePct, opponent }) : [],
    trends: findTrends(usable),
  };
}

export function useGameAnalysis(matches: readonly Match[], opponent?: string): GameAnalysis {
  const vision = useAppStore((s) => s.vision);
  const goals = useAppStore((s) => s.goals);
  return useMemo(() => analyseGame(matches, vision, goals, opponent), [matches, vision, goals, opponent]);
}
