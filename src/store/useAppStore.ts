/**
 * Local-first app store. Everything works offline and without an account; when the
 * user signs in, `lib/sync` pushes and pulls these records to Supabase.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import * as ops from '@/domain/matchOps';
import { addAttempt, drillFromTemplate, DrillTemplate, undoAttempt } from '@/domain/practice';
import { CaptureQuality } from '@/domain/capture/quality';
import { DEFAULT_GOALS, Goals, Match, Opponent, PracticeSession, Point, VideoSegment, Comment } from '@/domain/types';
import { newId } from '@/lib/id';
import { VisionResult } from '@/domain/vision';

/** Seam Vision state for one match. The full ball track is not persisted (see lib/cloud/vision). */
export interface VisionEntry {
  jobId?: string;
  status: 'idle' | 'uploading' | 'queued' | 'running' | 'done' | 'error';
  progress: number;
  message?: string;
  resultPath?: string;
  result?: VisionResult;
  /**
   * Videos too big for one file, being streamed to the worker in chunks, by segment index.
   * Persisted so an upload interrupted by closing the app resumes where it stopped.
   */
  stream?: Record<string, StreamProgress>;
}

export interface StreamProgress {
  /** Storage path of the whole video; chunks are `${base}.part-NNN`. */
  base: string;
  done: number;
  total: number;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface Settings {
  myName: string;
  theme: ThemeMode;
  highContrast: boolean;
  /** Extra-large scoring buttons for low vision or motor accessibility. */
  largeButtons: boolean;
  haptics: boolean;
  /** Announce the score aloud after every point. */
  spokenScore: boolean;
  voiceCommands: boolean;
  /** Listen for ball strikes and prompt when a point is over. */
  autoDetectPoints: boolean;
  /** Ask for serve/outcome details after each point. */
  detailedTagging: boolean;
  reduceMotion: boolean;
  /** Upload and analyse matches with video automatically when they end. */
  autoAnalyse: boolean;
  /** Log weather and wind on court when a match starts (uses location once). */
  logWeather: boolean;
  onboarded: boolean;
  /** Frame rate and size to record at. Steps down by itself when the phone can't keep up. */
  captureQuality: CaptureQuality;
}

export const DEFAULT_SETTINGS: Settings = {
  myName: '',
  theme: 'light',
  highContrast: false,
  largeButtons: false,
  haptics: true,
  spokenScore: true,
  voiceCommands: false,
  autoDetectPoints: true,
  detailedTagging: false,
  reduceMotion: false,
  autoAnalyse: true,
  logWeather: true,
  onboarded: false,
  captureQuality: 'standard',
};

interface AppState {
  matches: Record<string, Match>;
  sessions: Record<string, PracticeSession>;
  opponents: Record<string, Opponent>;
  /** Ids deleted locally and not yet pushed. */
  tombstones: { kind: 'match' | 'session' | 'opponent'; id: string }[];
  goals: Goals;
  settings: Settings;
  lastSyncAt: string | null;
  vision: Record<string, VisionEntry>;
  setVision: (matchId: string, patch: Partial<VisionEntry>) => void;

  createMatch: (input: Omit<ops.NewMatchInput, 'id'>) => Match;
  mutateMatch: (id: string, fn: (m: Match) => Match) => void;
  addPoint: (matchId: string, point: Omit<Point, 'id'>) => void;
  updatePoint: (matchId: string, pointId: string, patch: Partial<Omit<Point, 'id'>>) => void;
  removePoint: (matchId: string, pointId: string) => void;
  undoPoint: (matchId: string) => void;
  addMatchSegment: (matchId: string, seg: VideoSegment) => void;
  addComment: (matchId: string, comment: Omit<Comment, 'id' | 'createdAt'>) => void;
  deleteMatch: (id: string) => void;

  ensureOpponent: (name: string) => Opponent | undefined;

  createSession: (title: string, templates: DrillTemplate[]) => PracticeSession;
  mutateSession: (id: string, fn: (s: PracticeSession) => PracticeSession) => void;
  recordAttempt: (sessionId: string, drillId: string, ok: boolean, t?: number) => void;
  undoAttempt: (sessionId: string, drillId: string) => void;
  addDrill: (sessionId: string, template: DrillTemplate) => void;
  endSession: (id: string) => void;
  addSessionSegment: (sessionId: string, seg: VideoSegment) => void;
  deleteSession: (id: string) => void;

  setGoals: (goals: Partial<Goals>) => void;
  setSettings: (settings: Partial<Settings>) => void;

  /** Used by sync to apply remote records. */
  applyRemote: (data: { matches?: Match[]; sessions?: PracticeSession[]; opponents?: Opponent[]; deleted?: AppState['tombstones'] }) => void;
  clearTombstones: (ids: string[]) => void;
  setLastSync: (iso: string) => void;
  resetAll: () => void;
}

const nowIso = (): string => new Date().toISOString();

const without = <T,>(rec: Record<string, T>, id: string): Record<string, T> => {
  const { [id]: _removed, ...rest } = rec;
  return rest;
};

/** Keep whichever copy changed last. */
const newer = <T extends { updatedAt: string }>(local: T | undefined, remote: T): T =>
  !local || remote.updatedAt > local.updatedAt ? remote : local;

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      matches: {},
      sessions: {},
      opponents: {},
      tombstones: [],
      goals: DEFAULT_GOALS,
      settings: DEFAULT_SETTINGS,
      lastSyncAt: null,
      vision: {},
      setVision: (matchId, patch) =>
        set((s) => ({ vision: { ...s.vision, [matchId]: { status: 'idle', progress: 0, ...(s.vision[matchId] as VisionEntry | undefined), ...patch } } })),

      createMatch: (input) => {
        const opponent = get().ensureOpponent(input.opponentName);
        const match = ops.createMatch({ ...input, id: newId(), opponentId: opponent?.id });
        set((s) => ({ matches: { ...s.matches, [match.id]: match } }));
        return match;
      },
      mutateMatch: (id, fn) =>
        set((s) => {
          const m = s.matches[id];
          return m ? { matches: { ...s.matches, [id]: fn(m) } } : s;
        }),
      addPoint: (matchId, point) => get().mutateMatch(matchId, (m) => ops.addPoint(m, { ...point, id: newId() })),
      updatePoint: (matchId, pointId, patch) => get().mutateMatch(matchId, (m) => ops.updatePoint(m, pointId, patch)),
      removePoint: (matchId, pointId) => get().mutateMatch(matchId, (m) => ops.removePoint(m, pointId)),
      undoPoint: (matchId) => get().mutateMatch(matchId, ops.undoLastPoint),
      addMatchSegment: (matchId, seg) => get().mutateMatch(matchId, (m) => ops.addSegment(m, seg)),
      addComment: (matchId, c) =>
        get().mutateMatch(matchId, (m) => ({
          ...ops.mergeComments(m, [{ ...c, id: newId(), createdAt: nowIso() }]),
          updatedAt: nowIso(),
        })),
      deleteMatch: (id) =>
        set((s) => ({ matches: without(s.matches, id), tombstones: [...s.tombstones, { kind: 'match', id }] })),

      ensureOpponent: (name) => {
        const clean = name.trim();
        if (!clean) return undefined;
        const existing = Object.values(get().opponents).find((o) => o.name.toLowerCase() === clean.toLowerCase());
        if (existing) return existing;
        const opponent: Opponent = { id: newId(), name: clean, createdAt: nowIso() };
        set((s) => ({ opponents: { ...s.opponents, [opponent.id]: opponent } }));
        return opponent;
      },

      createSession: (title, templates) => {
        const now = nowIso();
        const session: PracticeSession = {
          id: newId(),
          title: title.trim() || 'Practice',
          startedAt: now,
          drills: templates.map((t) => drillFromTemplate(t, newId())),
          video: [],
          updatedAt: now,
        };
        set((s) => ({ sessions: { ...s.sessions, [session.id]: session } }));
        return session;
      },
      mutateSession: (id, fn) =>
        set((s) => {
          const x = s.sessions[id];
          return x ? { sessions: { ...s.sessions, [id]: { ...fn(x), updatedAt: nowIso() } } } : s;
        }),
      recordAttempt: (sessionId, drillId, ok, t) =>
        get().mutateSession(sessionId, (s) => ({
          ...s,
          drills: s.drills.map((d) => (d.id === drillId ? addAttempt(d, { ok, t }) : d)),
        })),
      undoAttempt: (sessionId, drillId) =>
        get().mutateSession(sessionId, (s) => ({
          ...s,
          drills: s.drills.map((d) => (d.id === drillId ? undoAttempt(d) : d)),
        })),
      addDrill: (sessionId, template) =>
        get().mutateSession(sessionId, (s) => ({ ...s, drills: [...s.drills, drillFromTemplate(template, newId())] })),
      endSession: (id) => get().mutateSession(id, (s) => (s.endedAt ? s : { ...s, endedAt: nowIso() })),
      addSessionSegment: (sessionId, seg) =>
        get().mutateSession(sessionId, (s) => ({
          ...s,
          video: [...s.video.filter((v) => v.index !== seg.index), seg].sort((a, b) => a.index - b.index),
        })),
      deleteSession: (id) =>
        set((s) => ({ sessions: without(s.sessions, id), tombstones: [...s.tombstones, { kind: 'session', id }] })),

      setGoals: (goals) => set((s) => ({ goals: { ...s.goals, ...goals } })),
      setSettings: (settings) => set((s) => ({ settings: { ...s.settings, ...settings } })),

      applyRemote: ({ matches = [], sessions = [], opponents = [], deleted = [] }) =>
        set((s) => {
          let nextMatches = { ...s.matches };
          let nextSessions = { ...s.sessions };
          let nextOpponents = { ...s.opponents };
          matches.forEach((m) => {
            nextMatches[m.id] = newer(nextMatches[m.id], m);
          });
          sessions.forEach((x) => {
            nextSessions[x.id] = newer(nextSessions[x.id], x);
          });
          opponents.forEach((o) => {
            nextOpponents[o.id] = nextOpponents[o.id] ?? o;
          });
          deleted.forEach((d) => {
            if (d.kind === 'match') nextMatches = without(nextMatches, d.id);
            if (d.kind === 'session') nextSessions = without(nextSessions, d.id);
            if (d.kind === 'opponent') nextOpponents = without(nextOpponents, d.id);
          });
          return { matches: nextMatches, sessions: nextSessions, opponents: nextOpponents };
        }),
      clearTombstones: (ids) => set((s) => ({ tombstones: s.tombstones.filter((t) => !ids.includes(t.id)) })),
      setLastSync: (iso) => set({ lastSyncAt: iso }),
      resetAll: () =>
        set({ matches: {}, sessions: {}, opponents: {}, tombstones: [], goals: DEFAULT_GOALS, lastSyncAt: null, vision: {} }),
    }),
    {
      name: 'seam-store-v1',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      partialize: (s) => ({
        matches: s.matches,
        sessions: s.sessions,
        opponents: s.opponents,
        tombstones: s.tombstones,
        goals: s.goals,
        settings: s.settings,
        lastSyncAt: s.lastSyncAt,
        vision: s.vision,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { ...current, ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) }, goals: { ...DEFAULT_GOALS, ...(p.goals ?? {}) } };
      },
    },
  ),
);

/** Sorted newest first. */
export const selectMatches = (s: AppState): Match[] =>
  Object.values(s.matches).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const selectSessions = (s: AppState): PracticeSession[] =>
  Object.values(s.sessions).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
