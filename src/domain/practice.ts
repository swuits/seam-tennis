/**
 * Practice sessions, drill templates, weekly goals and streaks.
 */
import { replay } from './scoring';
import { computeStats, pct } from './stats';
import { Drill, DrillAttempt, DrillKind, Goals, Match, PracticeSession } from './types';

export interface DrillTemplate {
  name: string;
  kind: DrillKind;
  target?: number;
  description: string;
}

export const DRILL_TEMPLATES: DrillTemplate[] = [
  { name: 'First serves — deuce side', kind: 'serve', target: 0.65, description: 'Flat or slice first serves into the deuce box.' },
  { name: 'First serves — ad side', kind: 'serve', target: 0.65, description: 'First serves into the ad box.' },
  { name: 'Second serves (kick)', kind: 'serve', target: 0.9, description: 'Spin serves you would trust on break point.' },
  { name: 'Serve out wide', kind: 'serve', target: 0.5, description: 'Hit the wide third of the service box.' },
  { name: 'Serve down the T', kind: 'serve', target: 0.5, description: 'Hit the centre third of the service box.' },
  { name: 'Returns deep', kind: 'return', target: 0.7, description: 'Returns landing past the service line.' },
  { name: 'Cross-court forehands', kind: 'groundstroke', target: 0.8, description: 'Rally cross-court, land past the service line.' },
  { name: 'Cross-court backhands', kind: 'groundstroke', target: 0.8, description: 'Rally cross-court on the backhand side.' },
  { name: 'Down the line', kind: 'groundstroke', target: 0.6, description: 'Change direction down the line.' },
  { name: 'Approach + volley', kind: 'volley', target: 0.7, description: 'Approach shot then put the volley away.' },
  { name: 'Overheads', kind: 'overhead', target: 0.8, description: 'Smash lobs fed from the baseline.' },
  { name: 'Rally to 20', kind: 'rally', target: 0.5, description: 'Count rallies that reach 20 balls.' },
  { name: 'Pressure games', kind: 'custom', target: 0.5, description: 'Start every game at 30–40 on your serve. Make = you hold.' },
];

export function drillFromTemplate(t: DrillTemplate, id: string): Drill {
  return { id, name: t.name, kind: t.kind, target: t.target, attempts: [] };
}

export const addAttempt = (drill: Drill, attempt: DrillAttempt): Drill => ({
  ...drill,
  attempts: [...drill.attempts, attempt],
});

export const undoAttempt = (drill: Drill): Drill => ({ ...drill, attempts: drill.attempts.slice(0, -1) });

export interface DrillSummary {
  made: number;
  total: number;
  rate: number | null;
  /** Longest run of consecutive makes. */
  bestStreak: number;
  /** Success rate over the last 10 attempts. */
  recentRate: number | null;
  onTarget: boolean | null;
}

export function summariseDrill(drill: Drill): DrillSummary {
  const made = drill.attempts.filter((a) => a.ok).length;
  const total = drill.attempts.length;
  let run = 0;
  let best = 0;
  drill.attempts.forEach((a) => {
    run = a.ok ? run + 1 : 0;
    best = Math.max(best, run);
  });
  const recent = drill.attempts.slice(-10);
  const rate = pct({ made, total });
  return {
    made,
    total,
    rate,
    bestStreak: best,
    recentRate: pct({ made: recent.filter((a) => a.ok).length, total: recent.length }),
    onTarget: rate === null || drill.target === undefined ? null : rate >= drill.target,
  };
}

export function sessionMinutes(s: PracticeSession, now: Date = new Date()): number {
  const end = s.endedAt ? new Date(s.endedAt) : now;
  return Math.max(0, Math.round((end.getTime() - new Date(s.startedAt).getTime()) / 60000));
}

/** Monday 00:00 local time of the week containing `d`. */
export function weekStart(d: Date): Date {
  const out = new Date(d);
  const day = (out.getDay() + 6) % 7;
  out.setHours(0, 0, 0, 0);
  out.setDate(out.getDate() - day);
  return out;
}

export interface WeeklyProgress {
  minutes: number;
  matches: number;
  firstServePct: number | null;
  minutesPct: number;
  matchesPct: number;
}

function matchMinutes(m: Match): number {
  const stats = computeStats(m);
  if (stats.durationSec !== null) return Math.round(stats.durationSec / 60);
  // Without timestamps, assume ~40 s per point including changeovers.
  return Math.round((m.points.length * 40) / 60);
}

export function weeklyProgress(
  goals: Goals,
  matches: readonly Match[],
  sessions: readonly PracticeSession[],
  now: Date = new Date(),
): WeeklyProgress {
  const start = weekStart(now).getTime();
  const inWeek = (iso: string): boolean => new Date(iso).getTime() >= start;
  const weekMatches = matches.filter((m) => inWeek(m.createdAt) && m.points.length > 0);
  const weekSessions = sessions.filter((s) => inWeek(s.startedAt));
  const minutes =
    weekMatches.reduce((s, m) => s + matchMinutes(m), 0) + weekSessions.reduce((s, x) => s + sessionMinutes(x, now), 0);
  const serve = weekMatches.reduce(
    (acc, m) => {
      const st = computeStats(m).me.firstServeIn;
      return { made: acc.made + st.made, total: acc.total + st.total };
    },
    { made: 0, total: 0 },
  );
  return {
    minutes,
    matches: weekMatches.length,
    firstServePct: pct(serve),
    minutesPct: goals.weeklyMinutes > 0 ? Math.min(1, minutes / goals.weeklyMinutes) : 0,
    matchesPct: goals.weeklyMatches > 0 ? Math.min(1, weekMatches.length / goals.weeklyMatches) : 0,
  };
}

const dayKey = (d: Date): string => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Consecutive days (ending today or yesterday) with at least one match or session. */
export function playStreak(matches: readonly Match[], sessions: readonly PracticeSession[], now: Date = new Date()): number {
  const days = new Set([...matches.map((m) => m.createdAt), ...sessions.map((s) => s.startedAt)].map((iso) => dayKey(new Date(iso))));
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export interface Record {
  wins: number;
  losses: number;
}

export function winLossRecord(matches: readonly Match[]): Record {
  return matches.reduce<Record>(
    (acc, m) => {
      const w = replay(m.format, m.firstServer, m.points).state.winner;
      if (w === 'me') return { ...acc, wins: acc.wins + 1 };
      if (w === 'opp') return { ...acc, losses: acc.losses + 1 };
      return acc;
    },
    { wins: 0, losses: 0 },
  );
}
