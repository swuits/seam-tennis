/** A simulated phone: its own copy of the app's modules, its own storage, its own clock and signal. */
import { TestDb } from './pgSupabase';

export interface Device {
  store: typeof import('@/store/useAppStore').useAppStore;
  sync: typeof import('@/lib/sync');
  disk: Map<string, string>;
  online: boolean;
  user: string | null;
  /** Milliseconds this device's clock is off by. */
  clockSkew: number;
  /** Do something on this device (with its clock). */
  on: <T>(fn: () => T) => T;
  /** Sync with this device's clock. */
  syncNow: () => Promise<import('@/lib/sync').SyncResult>;
  rpcReplyLost: boolean;
}

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

const RealDate = Date;

export async function newDevice(db: TestDb, user: string | null, disk = new Map<string, string>()): Promise<Device> {
  const d = { online: true, user, clockSkew: 0, disk, rpcReplyLost: false } as Device;
  d.on = (fn) => {
    const base = RealDate.now;
    if (d.clockSkew === 0) return fn();
    class SkewedDate extends RealDate {
      constructor(...a: unknown[]) {
        if (a.length) super(...(a as [number]));
        else super(base() + d.clockSkew);
      }
      static now(): number {
        return base() + d.clockSkew;
      }
    }
    global.Date = SkewedDate as DateConstructor;
    const restore = () => {
      global.Date = RealDate;
    };
    let out: ReturnType<typeof fn>;
    try {
      out = fn();
    } catch (e) {
      restore();
      throw e;
    }
    if (out instanceof Promise) return out.finally(restore) as typeof out;
    restore();
    return out;
  };

  jest.isolateModules(() => {
    jest.doMock('@react-native-async-storage/async-storage', () => ({
      __esModule: true,
      default: {
        getAllKeys: async () => [...disk.keys()],
        getItem: async (k: string) => disk.get(k) ?? null,
        multiGet: async (ks: string[]) => ks.map((k) => [k, disk.get(k) ?? null]),
        setItem: async (k: string, v: string) => void disk.set(k, v),
        multiRemove: async (ks: string[]) => ks.forEach((k) => disk.delete(k)),
      },
    }));
    const client = db.client(() => d.user, () => d.online);
    jest.doMock('@/lib/supabase', () => ({
      isCloudEnabled: true,
      webBaseUrl: () => 'https://seam.test',
      requireSupabase: () => ({
        ...client,
        rpc: async (fn: string, args: Record<string, unknown>) => {
          const res = await client.rpc(fn, args);
          if (d.rpcReplyLost && fn === 'sync_push') return { data: null, error: { message: 'Network request failed' } };
          return res;
        },
      }),
    }));
    d.store = require('@/store/useAppStore').useAppStore;
    d.sync = require('@/lib/sync');
  });
  await settle();
  d.syncNow = () => d.on(() => d.sync.syncNow());
  return d;
}
