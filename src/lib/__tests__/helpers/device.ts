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
  /** Video files on this device: "<owner>/<index>" → bytes. */
  files: Map<string, number>;
  /** Uploads sent, and how many more may finish before the app is "killed". */
  uploads: string[];
  uploadsLeft: number;
  network: 'WIFI' | 'CELLULAR' | 'NONE';
  cloud: typeof import('@/lib/cloud/videoCloud');
  queue: typeof import('@/lib/cloud/uploads');
  account: typeof import('@/lib/account');
}

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

const RealDate = Date;

export async function newDevice(db: TestDb, user: string | null, disk = new Map<string, string>()): Promise<Device> {
  const d = { online: true, user, clockSkew: 0, disk, rpcReplyLost: false, files: new Map(), uploads: [], uploadsLeft: Infinity, network: 'WIFI' } as unknown as Device;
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
    const sizeOf = (seg: { index: number }, owner?: string) => d.files.get(`${owner}/${seg.index}`) ?? null;
    jest.doMock('@/lib/video/videoStore', () => ({
      segmentByteSize: async (seg: { index: number }, owner: string) => sizeOf(seg, owner),
      deleteOwner: async (owner: string) => [...d.files.keys()].filter((k) => k.startsWith(`${owner}/`)).forEach((k) => d.files.delete(k)),
      localFileFor: (seg: { index: number }, owner: string) => {
        const size = sizeOf(seg, owner);
        return size === null
          ? null
          : {
              size,
              createUploadTask: (url: string) => ({
                uploadAsync: async () => {
                  if (d.uploadsLeft <= 0) throw new Error('The network connection was lost.');
                  d.uploadsLeft--;
                  d.uploads.push(url.slice(4));
                  await db.put(url.slice(4), size);
                  return { status: 200, body: '', headers: {} };
                },
              }),
            };
      },
    }));
    jest.doMock('expo-network', () => ({ NetworkStateType: { CELLULAR: 'CELLULAR' }, getNetworkStateAsync: async () => ({ type: d.network, isConnected: d.network !== 'NONE' }) }));
    d.store = require('@/store/useAppStore').useAppStore;
    d.sync = require('@/lib/sync');
    d.cloud = require('@/lib/cloud/videoCloud');
    d.queue = require('@/lib/cloud/uploads');
    d.account = require('@/lib/account');
    void require('@/lib/network').uploadGate(); // loads this device's network mock now, not later from another registry
  });
  await settle();
  d.syncNow = () => d.on(() => d.sync.syncNow());
  return d;
}
