/**
 * Local-first app store. Everything works offline and without an account; when the
 * user signs in, `lib/sync` pushes and pulls these records to Supabase.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import * as ops from '@/domain/matchOps';
import { addAttempt, drillFromTemplate, DrillTemplate, undoAttempt } from '@/domain/practice';
import { CaptureQuality } from '@/domain/capture/quality';
import { duplicateOpponents, losesWork, mergeMatch, mergeOpponent, mergeSession, sameJson } from '@/domain/merge';
import { EMPTY_PLAYER, parsePlayer, PlayerProfile } from '@/domain/player';
import { DEFAULT_GOALS, Goals, Match, Opponent, PracticeSession, Point, VideoSegment, Comment } from '@/domain/types';
import { newId } from '@/lib/id';
import { VisionResult } from '@/domain/vision';
import { accountPrefix, createRecordStorage, StorageReport } from './recordStorage';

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
  /** Short sound effects for points, games and prompts. */
  sounds: boolean;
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
  /** Turn the screen black while filming, after a few seconds without a touch. */
  blackScreen: boolean;
  /** Back up and upload video only on Wi-Fi: an hour of video is over 1 GB. */
  wifiOnlyUploads: boolean;
  /** The surface the app is painted in until a match says otherwise. Unset: your last match's. */
  court?: NonNullable<Match['surface']>;
  /** Most hits in a row at keep-ups, the game on Home. Unset until you play. */
  keepUpsBest?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  myName: '',
  theme: 'light',
  highContrast: false,
  largeButtons: false,
  haptics: true,
  sounds: true,
  voiceCommands: false,
  autoDetectPoints: true,
  detailedTagging: false,
  reduceMotion: false,
  autoAnalyse: true,
  logWeather: true,
  onboarded: false,
  captureQuality: 'standard',
  blackScreen: false,
  wifiOnlyUploads: true,
};

export type RecordKind = 'match' | 'session' | 'opponent';
type AnyRecord = Match | PracticeSession | Opponent;

/** What this device knows about the server's copy of one record. */
export interface SyncedRecord {
  /** Server revision last seen (null: never uploaded). */
  rev: number | null;
  /** `updatedAt` of the version both sides agree on. A different local value means "not uploaded yet". */
  stamp: string;
  /** Version being uploaded; if the reply is lost, this tells our own copy from someone else's. */
  sending?: string;
  /** The server refused this version (the stamp it refused, and why). */
  rejected?: { stamp: string; reason: string };
}

export interface SyncState {
  /** The account the records on this device belong to (null until the first sign-in). */
  accountId: string | null;
  /** Newest server revision seen, per kind. */
  cursors: Record<RecordKind, number>;
  records: Record<string, SyncedRecord>;
  profile: SyncedRecord;
}

export const NEW_SYNC: SyncState = { accountId: null, cursors: { match: 0, session: 0, opponent: 0 }, records: {}, profile: { rev: null, stamp: '' } };

/** The version that lost when two devices changed the same record: kept so it can be restored. */
export interface ConflictCopy {
  kind: 'match' | 'session';
  record: Match | PracticeSession;
  at: string;
}
const MAX_CONFLICT_COPIES = 20;

/** Video belonging to something that was deleted, still to be removed from this device and the cloud. */
export interface MediaTrash {
  ownerId: string;
  /** Don't delete this device's file before this time. */
  localAfter: string;
  cloudDone?: boolean;
}
/** Deleted on another device: keep this device's video this long, in case it was a mistake. */
export const REMOTE_DELETE_GRACE_MS = 30 * 86_400_000;

export interface RemoteRecord {
  id: string;
  rev: number;
  deleted: boolean;
  /** Validated record; undefined when deleted or unreadable. */
  record?: AnyRecord;
}

interface AppState {
  matches: Record<string, Match>;
  sessions: Record<string, PracticeSession>;
  opponents: Record<string, Opponent>;
  /** Ids deleted locally and not yet pushed. */
  tombstones: { kind: RecordKind; id: string }[];
  goals: Goals;
  settings: Settings;
  lastSyncAt: string | null;
  player: PlayerProfile;
  /** When goals, name or player profile last changed ('' = never touched on this device). */
  profileUpdatedAt: string;
  sync: SyncState;
  conflicts: ConflictCopy[];
  mediaTrash: MediaTrash[];
  /** Whether saving to this device works. Not persisted. */
  storageHealth: StorageReport;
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

  setPlayer: (patch: Partial<PlayerProfile>) => void;

  /** Put records straight into the store, keeping the newest of each. */
  applyRemote: (data: { matches?: Match[]; sessions?: PracticeSession[]; opponents?: Opponent[]; deleted?: AppState['tombstones'] }) => void;
  /** Sync: merge a page of server records and move that kind's cursor. */
  mergeRemote: (kind: RecordKind, rows: RemoteRecord[], cursor?: number) => void;
  setSync: (fn: (s: SyncState) => SyncState) => void;
  applyRemoteProfile: (p: { goals?: Goals; player: PlayerProfile; myName: string; updatedAt: string }) => void;
  /** Make the device show `accountId`'s records, setting any other account's aside untouched. */
  switchAccount: (accountId: string) => Promise<void>;
  restoreConflict: (index: number) => void;
  dismissConflict: (index: number) => void;
  setMediaTrash: (fn: (t: MediaTrash[]) => MediaTrash[]) => void;
  clearTombstones: (ids: string[]) => void;
  setLastSync: (iso: string) => void;
  resetAll: () => void;
}

const nowIso = (): string => new Date().toISOString();

const without = <T,>(rec: Record<string, T>, id: string): Record<string, T> => {
  const { [id]: _removed, ...rest } = rec;
  return rest;
};

export const recordStamp = (r: AnyRecord): string => r.updatedAt ?? ('createdAt' in r ? r.createdAt : '');

const BAGS = { match: 'matches', session: 'sessions', opponent: 'opponents' } as const;
export const bagOf = (s: Pick<AppState, 'matches' | 'sessions' | 'opponents'>, kind: RecordKind): Record<string, AnyRecord> => s[BAGS[kind]];

const mergeAny = (kind: RecordKind, local: AnyRecord, remote: AnyRecord): AnyRecord =>
  kind === 'match' ? mergeMatch(local as Match, remote as Match) : kind === 'session' ? mergeSession(local as PracticeSession, remote as PracticeSession) : mergeOpponent(local as Opponent, remote as Opponent);

const trashFor = (ownerId: string, graceMs: number): MediaTrash => ({ ownerId, localAfter: new Date(Date.now() + graceMs).toISOString() });

/** Fold one server record into the state. Pure, so a whole page is applied in one store update. */
function mergeOne(s: AppState, kind: RecordKind, row: RemoteRecord): AppState {
  const bagName = BAGS[kind];
  const local = bagOf(s, kind)[row.id] as AnyRecord | undefined;
  const known = s.sync.records[row.id] as SyncedRecord | undefined;
  const track = (stamp: string): SyncState => ({ ...s.sync, records: { ...s.sync.records, [row.id]: { rev: row.rev, stamp } } });
  if (known?.rev === row.rev) return s; // already have it

  // Before revisions existed the only record of "already uploaded" was the time of the last sync.
  const savedBefore = local !== undefined && !known && s.lastSyncAt !== null && recordStamp(local) <= s.lastSyncAt;

  if (row.deleted) {
    const unsaved = local && !savedBefore && recordStamp(local) !== known?.stamp && recordStamp(local) !== known?.sending;
    // Work this device hasn't uploaded survives a delete made elsewhere: it is uploaded again.
    if (local && unsaved) return { ...s, sync: track('') };
    return {
      ...s,
      [bagName]: without(bagOf(s, kind), row.id),
      tombstones: s.tombstones.filter((t) => t.id !== row.id),
      sync: track(''),
      mediaTrash: local && kind !== 'opponent' ? [...s.mediaTrash, trashFor(row.id, REMOTE_DELETE_GRACE_MS)] : s.mediaTrash,
    };
  }
  // Deleted here and not uploaded yet: the delete still stands, on top of the revision just seen.
  if (s.tombstones.some((t) => t.id === row.id)) return { ...s, sync: track('') };
  // Unreadable (perhaps written by a newer version of Seam): remember the revision, change nothing.
  if (!row.record) return { ...s, sync: track(known?.stamp ?? '') };

  const remote = row.record;
  const stamp = recordStamp(remote);
  // Our own upload whose reply was lost, edited again since. (If it wasn't edited since, `clean` covers
  // it; same time but different contents means another device edited in the same millisecond.)
  const ownEcho = known?.sending !== undefined && known.sending === stamp && local !== undefined && recordStamp(local) !== stamp;
  const clean = !local || savedBefore || recordStamp(local) === known?.stamp || sameJson(local, remote);
  if (clean) return { ...s, [bagName]: { ...bagOf(s, kind), [row.id]: remote }, sync: track(stamp) };
  if (ownEcho) return { ...s, sync: track(stamp) }; // our own upload, edited again since

  const merged = mergeAny(kind, local, remote);
  const settled = sameJson(merged, remote);
  // Anything that differs from the server needs its own time, so it counts as "not uploaded yet".
  const record = settled ? remote : ({ ...merged, updatedAt: laterStamp(recordStamp(local), stamp) } as AnyRecord);
  const loser = recordStamp(local) > stamp ? remote : local;
  const lost = kind !== 'opponent' && losesWork(loser as Match, merged as Match);
  return {
    ...s,
    [bagName]: { ...bagOf(s, kind), [row.id]: record },
    sync: track(settled ? stamp : ''),
    conflicts: lost ? [{ kind: kind as 'match' | 'session', record: loser as Match, at: nowIso() }, ...s.conflicts].slice(0, MAX_CONFLICT_COPIES) : s.conflicts,
  };
}

/** A time strictly after both, so the merged version is newer than either original. */
const laterStamp = (a: string, b: string): string => new Date(Math.max(Date.now(), Date.parse(a) + 1 || 0, Date.parse(b) + 1 || 0)).toISOString();

/** Fold same-named opponents created on different devices into one, and re-link their matches. */
function mergeDuplicateOpponents(s: AppState): AppState {
  const dup = duplicateOpponents(Object.values(s.opponents));
  const ids = Object.keys(dup);
  const byName = new Map(Object.values(s.opponents).filter((o) => !dup[o.id]).map((o) => [o.name.trim().toLowerCase(), o.id]));
  const target = (m: Match): string | undefined => {
    if (!m.opponentId) return undefined;
    if (dup[m.opponentId]) return dup[m.opponentId];
    return s.opponents[m.opponentId] ? undefined : byName.get(m.opponentName.trim().toLowerCase());
  };
  const moved = Object.values(s.matches).filter((m) => target(m));
  if (ids.length === 0 && moved.length === 0) return s;
  const matches = { ...s.matches, ...Object.fromEntries(moved.map((m) => [m.id, { ...m, opponentId: target(m), updatedAt: laterStamp(m.updatedAt, m.updatedAt) }])) };
  return {
    ...s,
    matches,
    opponents: Object.fromEntries(Object.entries(s.opponents).filter(([id]) => !dup[id])),
    tombstones: [...s.tombstones, ...ids.map((id) => ({ kind: 'opponent' as const, id }))],
  };
}

/** The part of the state that belongs to one account. */
const accountSlice = (s: AppState) => ({
  matches: s.matches,
  sessions: s.sessions,
  opponents: s.opponents,
  tombstones: s.tombstones,
  goals: s.goals,
  lastSyncAt: s.lastSyncAt,
  player: s.player,
  profileUpdatedAt: s.profileUpdatedAt,
  sync: s.sync,
  conflicts: s.conflicts,
  mediaTrash: s.mediaTrash,
  vision: s.vision,
  myName: s.settings.myName,
});
type AccountSlice = ReturnType<typeof accountSlice>;

const EMPTY_ACCOUNT: AccountSlice = {
  matches: {},
  sessions: {},
  opponents: {},
  tombstones: [],
  goals: DEFAULT_GOALS,
  lastSyncAt: null,
  player: EMPTY_PLAYER,
  profileUpdatedAt: '',
  sync: NEW_SYNC,
  conflicts: [],
  mediaTrash: [],
  vision: {},
  myName: '',
};

const accountStorage = (accountId: string) =>
  createRecordStorage<AccountSlice>(
    AsyncStorage,
    (r) => {
      if (r.writeError || r.readError) throw new Error(r.writeError ?? r.readError);
    },
    accountPrefix(accountId),
  );

/** Keep whichever copy changed last. */
const newer = <T extends { updatedAt: string }>(local: T | undefined, remote: T): T =>
  !local || remote.updatedAt > local.updatedAt ? remote : local;

const STORE_VERSION = 1;

/** Storage problems are shown in the app, never hidden. Deferred: the first report can come before the store exists. */
function reportHealth(r: StorageReport): void {
  Promise.resolve().then(() => {
    const now = useAppStore.getState().storageHealth;
    // Only when something changed: every store update triggers a save, so a failing save must not report in a loop.
    if ((Object.keys(r) as (keyof StorageReport)[]).every((k) => now[k] === r[k])) return;
    useAppStore.setState({ storageHealth: { ...now, ...r } });
  });
}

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
      player: EMPTY_PLAYER,
      profileUpdatedAt: '',
      sync: NEW_SYNC,
      conflicts: [],
      mediaTrash: [],
      storageHealth: {},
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
        set((s) => ({ matches: without(s.matches, id), vision: without(s.vision, id), tombstones: [...s.tombstones, { kind: 'match', id }], mediaTrash: [...s.mediaTrash, trashFor(id, 0)] })),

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
        set((s) => ({ sessions: without(s.sessions, id), tombstones: [...s.tombstones, { kind: 'session', id }], mediaTrash: [...s.mediaTrash, trashFor(id, 0)] })),

      setGoals: (goals) => set((s) => ({ goals: { ...s.goals, ...goals }, profileUpdatedAt: nowIso() })),
      setSettings: (settings) =>
        set((s) => ({
          settings: { ...s.settings, ...settings },
          // The name is part of the synced profile; the other settings belong to this device.
          ...(settings.myName !== undefined && settings.myName !== s.settings.myName ? { profileUpdatedAt: nowIso() } : {}),
        })),
      setPlayer: (patch) => set((s) => ({ player: parsePlayer({ ...s.player, ...patch }), profileUpdatedAt: nowIso() })),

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
      mergeRemote: (kind, rows, cursor) =>
        set((s) => {
          const next = rows.reduce((acc, row) => mergeOne(acc, kind, row), s);
          const moved = cursor === undefined ? next : { ...next, sync: { ...next.sync, cursors: { ...next.sync.cursors, [kind]: Math.max(next.sync.cursors[kind], cursor) } } };
          return kind === 'opponent' ? mergeDuplicateOpponents(moved) : moved;
        }),
      setSync: (fn) => set((s) => ({ sync: fn(s.sync) })),
      applyRemoteProfile: (p) =>
        set((s) => ({ goals: { ...DEFAULT_GOALS, ...(p.goals ?? s.goals) }, player: p.player, profileUpdatedAt: p.updatedAt, settings: { ...s.settings, myName: p.myName || s.settings.myName } })),
      switchAccount: async (accountId) => {
        const s = get();
        const owner = s.sync.accountId;
        if (owner === accountId) return;
        if (!owner) {
          // First sign-in: everything recorded so far without an account joins this one.
          set({ sync: { ...s.sync, accountId } });
          return;
        }
        const leaving = accountStorage(owner);
        await leaving.getItem('');
        await leaving.setItem('', { state: accountSlice(s), version: STORE_VERSION });
        const arriving = await accountStorage(accountId).getItem('');
        const { myName, ...slice } = { ...EMPTY_ACCOUNT, ...(arriving?.state ?? {}) };
        // Something was scored while the old records were being set aside: start again with it included.
        if (get().matches !== s.matches || get().sessions !== s.sessions) return get().switchAccount(accountId);
        set({ ...slice, sync: { ...slice.sync, accountId }, settings: { ...get().settings, myName } });
      },
      restoreConflict: (index) =>
        set((s) => {
          const c = s.conflicts[index] as ConflictCopy | undefined;
          if (!c) return s;
          const bag = bagOf(s, c.kind);
          const current = bag[c.record.id] as Match | PracticeSession | undefined;
          const video = current ? { video: current.video } : {};
          const restored = { ...c.record, ...video, updatedAt: laterStamp(recordStamp(c.record), current ? recordStamp(current) : '') } as Match;
          const others = s.conflicts.filter((_, i) => i !== index);
          // The version being replaced takes its place in the list, so restoring can be undone.
          return {
            [BAGS[c.kind]]: { ...bag, [c.record.id]: restored },
            tombstones: s.tombstones.filter((t) => t.id !== c.record.id),
            conflicts: current ? [{ kind: c.kind, record: current, at: nowIso() }, ...others] : others,
          };
        }),
      dismissConflict: (index) => set((s) => ({ conflicts: s.conflicts.filter((_, i) => i !== index) })),
      setMediaTrash: (fn) => set((s) => ({ mediaTrash: fn(s.mediaTrash) })),
      clearTombstones: (ids) => set((s) => ({ tombstones: s.tombstones.filter((t) => !ids.includes(t.id)) })),
      setLastSync: (iso) => set({ lastSyncAt: iso }),
      resetAll: () =>
        set((s) => {
          const { myName: _name, ...empty } = EMPTY_ACCOUNT;
          return { ...empty, storageHealth: s.storageHealth };
        }),
    }),
    {
      name: 'seam-store-v1',
      storage: createRecordStorage<Partial<AppState>>(AsyncStorage, reportHealth),
      version: STORE_VERSION,
      // Without this, a future version bump would silently discard everything saved.
      migrate: (persisted) => persisted as Partial<AppState>,
      partialize: (s) => ({
        matches: s.matches,
        sessions: s.sessions,
        opponents: s.opponents,
        tombstones: s.tombstones,
        goals: s.goals,
        settings: s.settings,
        lastSyncAt: s.lastSyncAt,
        player: s.player,
        profileUpdatedAt: s.profileUpdatedAt,
        sync: s.sync,
        conflicts: s.conflicts,
        mediaTrash: s.mediaTrash,
        vision: s.vision,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        // A name or goals saved before profiles synced: upload them, but let any newer cloud profile win.
        const hasOldProfile = p.profileUpdatedAt === undefined && Boolean(p.settings?.myName || (p.goals && !sameJson(p.goals, DEFAULT_GOALS)));
        const profileUpdatedAt = p.profileUpdatedAt ?? (hasOldProfile ? new Date(0).toISOString() : '');
        return { ...current, ...p, profileUpdatedAt, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) }, goals: { ...DEFAULT_GOALS, ...(p.goals ?? {}) }, player: parsePlayer(p.player), sync: { ...NEW_SYNC, ...(p.sync ?? {}) } };
      },
    },
  ),
);

/** Sorted newest first. */
export const selectMatches = (s: AppState): Match[] =>
  Object.values(s.matches).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const selectSessions = (s: AppState): PracticeSession[] =>
  Object.values(s.sessions).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
