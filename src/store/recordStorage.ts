/**
 * Saves the store as one entry per record instead of one big blob.
 *
 * With a single blob every tap rewrote every match, one failed write lost everything after it, one
 * damaged byte lost everything, and Android refuses to read back any entry over 2 MB.
 *
 * Layout: `seam2:core` (settings, sync state, deletes), `seam2:matches:<id>`, `seam2:sessions:<id>`,
 * `seam2:opponents:<id>`, `seam2:vision:<id>`.
 */
import { PersistStorage, StorageValue } from 'zustand/middleware';

export interface KeyValueBackend {
  getAllKeys: () => Promise<readonly string[]>;
  getItem: (key: string) => Promise<string | null>;
  multiGet: (keys: string[]) => Promise<readonly (readonly [string, string | null])[]>;
  setItem: (key: string, value: string) => Promise<void>;
  multiRemove: (keys: string[]) => Promise<void>;
}

export const RECORD_KINDS = ['matches', 'sessions', 'opponents', 'vision'] as const;
type RecordKind = (typeof RECORD_KINDS)[number];
type Bag = Record<string, unknown>;

export const PREFIX = 'seam2:';
export const LEGACY_KEY = 'seam-store-v1';
export const DAMAGED_PREFIX = 'seam-damaged:';
const READ_BATCH = 40;

export interface StorageReport {
  /** A write failed; Seam keeps retrying with every change. */
  writeError?: string;
  /** Saved data couldn't be read at start. Nothing is overwritten while this is set. */
  readError?: string;
  /** Damaged entries set aside at start (kept under `seam-damaged:`). */
  damaged?: number;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const parse = (raw: string): { ok: true; value: unknown } | { ok: false } => {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
};

const stampOf = (v: unknown): string => String((v as { updatedAt?: string } | undefined)?.updatedAt ?? '');

/** Bring in the old single blob, keeping the newer copy of anything that exists in both. */
function withLegacy(state: Bag, legacy: Bag): Bag {
  const { matches: _m, sessions: _s, opponents: _o, vision: _v, ...core } = legacy;
  const merged = RECORD_KINDS.map((kind) => {
    const current = { ...((state[kind] ?? {}) as Bag) };
    Object.entries((legacy[kind] ?? {}) as Bag).forEach(([id, rec]) => {
      if (!current[id] || stampOf(rec) > stampOf(current[id])) current[id] = rec;
    });
    return [kind, current] as const;
  });
  return { ...state, ...core, ...Object.fromEntries(merged) };
}

/** Where another account's records wait on this device while someone else is signed in. */
export const accountPrefix = (accountId: string): string => `seam2@${accountId}:`;

/** Analysis results can be downloaded again; everything else in the entry must be kept. */
const withoutResult = (raw: string): string => {
  const parsed = parse(raw);
  return parsed.ok ? JSON.stringify({ ...(parsed.value as Bag), result: undefined }) : raw;
};

function legacyWithoutResults(raw: string): string {
  const blob = JSON.parse(raw) as { state?: { vision?: Bag } };
  if (!blob.state?.vision) return raw;
  const vision = Object.fromEntries(Object.entries(blob.state.vision).map(([id, v]) => [id, { ...(v as Bag), result: undefined }]));
  return JSON.stringify({ ...blob, state: { ...blob.state, vision } });
}

export function createRecordStorage<S>(backend: KeyValueBackend, report: (r: StorageReport) => void, prefix: string = PREFIX): PersistStorage<S> {
  /** What is on disk, by reference: records are immutable, so a new object means a change. */
  let onDisk: Record<RecordKind, Bag> = { matches: {}, sessions: {}, opponents: {}, vision: {} };
  let coreOnDisk = '';
  let loaded = false;
  let next: StorageValue<S> | null = null;
  let running: Promise<void> | null = null;
  let failing = false;

  async function load(): Promise<StorageValue<S> | null> {
    const keys = (await backend.getAllKeys()).filter((k) => k.startsWith(prefix));
    const entries: (readonly [string, string | null])[] = [];
    for (let i = 0; i < keys.length; i += READ_BATCH) entries.push(...(await backend.multiGet(keys.slice(i, i + READ_BATCH))));

    let core: { state: Bag; version?: number } | null = null;
    const records: Record<RecordKind, Bag> = { matches: {}, sessions: {}, opponents: {}, vision: {} };
    let damaged = 0;
    for (const [key, raw] of entries) {
      if (raw === null) continue;
      const parsed = parse(raw);
      if (!parsed.ok) {
        await backend.setItem(DAMAGED_PREFIX + key, raw);
        damaged++;
        continue;
      }
      if (key === `${prefix}core`) {
        core = parsed.value as { state: Bag; version?: number };
        coreOnDisk = raw;
        continue;
      }
      const [kind, id] = key.slice(prefix.length).split(/:(.*)/s);
      if ((RECORD_KINDS as readonly string[]).includes(kind)) records[kind as RecordKind][id] = parsed.value;
    }
    onDisk = records;
    let state: Bag = { ...(core?.state ?? {}), ...Object.fromEntries(RECORD_KINDS.map((k) => [k, { ...records[k] }])) };

    const legacyRaw = prefix === PREFIX ? await backend.getItem(LEGACY_KEY) : null;
    let legacy = false;
    if (legacyRaw !== null) {
      const parsed = parse(legacyRaw);
      if (parsed.ok) {
        state = withLegacy(state, ((parsed.value as { state?: Bag } | null)?.state ?? {}) as Bag);
        legacy = true;
      } else {
        damaged++; // left where it is, never deleted
      }
    }
    if (damaged) report({ damaged });
    if (!core && !legacy && keys.length === 0) return null;
    const value = { state: state as S, version: core?.version ?? 1 };
    if (legacy) {
      // The old blob is removed only after every record has been written in the new layout. If
      // that fails (a full disk), it stays put and this is retried at the next start.
      loaded = true;
      try {
        await write(value).catch(async () => {
          // Both copies don't fit: slim the old one down to what can't be downloaded again.
          await backend.setItem(LEGACY_KEY, legacyWithoutResults(legacyRaw as string));
          await write(value);
        });
        await backend.multiRemove([LEGACY_KEY]);
      } catch (e) {
        failing = true;
        report({ writeError: message(e) });
      }
    }
    return value;
  }

  /** Records first, then the core that refers to them, then removals: safe to be cut off anywhere. */
  async function write(value: StorageValue<S>): Promise<void> {
    const state = value.state as Bag;
    const removals: [RecordKind, string][] = [];
    for (const kind of RECORD_KINDS) {
      const now = (state[kind] ?? {}) as Bag;
      for (const [id, rec] of Object.entries(now)) {
        if (onDisk[kind][id] === rec) continue;
        await save(kind, id, JSON.stringify(rec));
        onDisk = { ...onDisk, [kind]: { ...onDisk[kind], [id]: rec } };
      }
      Object.keys(onDisk[kind]).forEach((id) => {
        if (!(id in now)) removals.push([kind, id]);
      });
    }
    const core = JSON.stringify({ state: Object.fromEntries(Object.entries(state).filter(([k]) => !(RECORD_KINDS as readonly string[]).includes(k))), version: value.version });
    if (core !== coreOnDisk) {
      await save('core', '', core);
      coreOnDisk = core;
    }
    if (removals.length) {
      await backend.multiRemove(removals.map(([kind, id]) => `${prefix}${kind}:${id}`));
      removals.forEach(([kind, id]) => {
        const { [id]: _gone, ...rest } = onDisk[kind];
        onDisk = { ...onDisk, [kind]: rest };
      });
    }
  }

  /** When storage is full, make room by dropping analysis results, which can be downloaded again. */
  async function save(kind: RecordKind | 'core', id: string, raw: string): Promise<void> {
    const key = kind === 'core' ? `${prefix}core` : `${prefix}${kind}:${id}`;
    try {
      await backend.setItem(key, raw);
    } catch {
      if (kind !== 'vision') await dropResults();
      await backend.setItem(key, kind === 'vision' ? withoutResult(raw) : raw);
    }
  }

  async function dropResults(): Promise<void> {
    const keys = (await backend.getAllKeys()).filter((k) => k.startsWith(`${prefix}vision:`));
    for (const key of keys) {
      const raw = await backend.getItem(key);
      if (raw !== null) await backend.setItem(key, withoutResult(raw));
    }
  }

  async function drain(): Promise<void> {
    while (next) {
      const value = next;
      next = null;
      try {
        await write(value);
        if (failing) {
          failing = false;
          report({ writeError: undefined });
        }
      } catch (e) {
        failing = true;
        report({ writeError: message(e) });
      }
    }
  }

  return {
    getItem: async () => {
      try {
        const value = await load();
        loaded = true;
        return value;
      } catch (e) {
        report({ readError: message(e) });
        throw e;
      }
    },
    // Until the saved data has been read, writing would replace it with an empty app.
    setItem: (_name, value) => {
      if (!loaded) return undefined;
      next = value;
      running ??= drain().finally(() => {
        running = null;
      });
      return running;
    },
    removeItem: async () => {
      const keys = (await backend.getAllKeys()).filter((k) => k.startsWith(prefix));
      await backend.multiRemove(keys);
      onDisk = { matches: {}, sessions: {}, opponents: {}, vision: {} };
      coreOnDisk = '';
    },
  };
}
