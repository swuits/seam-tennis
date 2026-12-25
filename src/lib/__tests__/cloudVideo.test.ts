/**
 * Backups, budgets, clean-up and account deletion, against the real database policies.
 * @jest-environment ./src/lib/__tests__/helpers/pgEnvironment.js
 */
import { DEFAULT_FORMAT, Match } from '@/domain/types';
import { Device, newDevice, settle } from './helpers/device';
import { TestDb } from './helpers/pgSupabase';

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const BEN = 'bbbbbbbb-0000-4000-8000-000000000002';
const MB = 1_000_000;

// Each simulated device loads its own copy of the app, on a real Postgres: seconds, not milliseconds, on a build server.
jest.setTimeout(60_000);

let db: TestDb;
let phone: Device;
beforeAll(async () => {
  db = await TestDb.start();
}, 30_000);
beforeEach(async () => {
  await db.reset();
  await db.addUser(ANN);
  await db.addUser(BEN);
  phone = await newDevice(db, ANN);
  await phone.syncNow();
});
afterAll(() => db.pg.close());

/** A finished match recorded on this device in one-minute parts. */
function record(d: Device, parts = 3, bytes = 19 * MB, createdAt = '2026-12-01T10:00:00.000Z'): Match {
  const s = d.store.getState();
  const m = s.createMatch({ myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT });
  for (let i = 0; i < parts; i++) {
    d.files.set(`${m.id}/${i}`, bytes);
    s.addMatchSegment(m.id, { index: i, uri: `file:///seg-${i}.mp4`, offset: i * 60, duration: 60 });
  }
  s.mutateMatch(m.id, (x) => ({ ...x, status: 'finished', createdAt }));
  return d.store.getState().matches[m.id];
}
const match = (d: Device, id: string): Match => d.store.getState().matches[id];
const keep = (d: Device, id: string) => d.store.getState().mutateMatch(id, (m) => ({ ...m, cloudCopy: 'keep' }));
const backup = (d: Device, m: Match) => d.cloud.backupVideo('match', m.id, match(d, m.id).video);

describe('background backup', () => {
  test('nothing is uploaded unless a backup was asked for', async () => {
    record(phone);
    await phone.queue.uploadPass();
    expect(phone.uploads).toEqual([]);
    expect(phone.queue.useUploads.getState()).toEqual({ state: 'idle' });
  });

  test('continues with the next part after the app was killed, and never sends a part twice', async () => {
    const m = record(phone, 4);
    keep(phone, m.id);
    phone.uploadsLeft = 2;
    await phone.queue.uploadPass();
    expect(phone.queue.useUploads.getState()).toMatchObject({ state: 'error', message: expect.stringContaining('connection') });
    await settle();
    // iOS finished part 3 after the app was gone: the cloud has it, the app doesn't know.
    await db.put(`${ANN}/${m.id}/seg-2.mp4`, 19 * MB);

    const restarted = await newDevice(db, ANN, phone.disk);
    phone.files.forEach((v, k) => restarted.files.set(k, v));
    await restarted.queue.uploadPass();
    expect(restarted.uploads).toEqual([`${ANN}/${m.id}/seg-3.mp4`]);
    expect(match(restarted, m.id).video.every((v) => v.remotePath && v.cloudAt)).toBe(true);
  });

  test('a half-finished file in the cloud is replaced', async () => {
    const m = record(phone, 1);
    await db.put(`${ANN}/${m.id}/seg-0.mp4`, 5 * MB);
    await backup(phone, m);
    expect(phone.uploads).toHaveLength(1);
  });

  test('waits for Wi-Fi unless mobile data is allowed', async () => {
    const m = record(phone, 1);
    keep(phone, m.id);
    phone.network = 'CELLULAR';
    await phone.queue.uploadPass();
    expect(phone.queue.useUploads.getState()).toMatchObject({ state: 'wifi', total: 1 });
    phone.network = 'NONE';
    await phone.queue.uploadPass();
    expect(phone.queue.useUploads.getState().state).toBe('offline');
    expect(phone.uploads).toEqual([]);
    phone.network = 'CELLULAR';
    phone.store.getState().setSettings({ wifiOnlyUploads: false });
    await phone.queue.uploadPass();
    expect(phone.uploads).toHaveLength(1);
  });

  test('a failing recording backs off and lets the next one through', async () => {
    const [a, b] = [record(phone, 1), record(phone, 1)];
    keep(phone, a.id);
    keep(phone, b.id);
    phone.uploadsLeft = 0;
    await phone.queue.uploadPass();
    phone.uploadsLeft = Infinity;
    await phone.queue.uploadPass();
    await phone.queue.uploadPass();
    expect(phone.uploads).toHaveLength(1); // the failed one is waiting its turn
    await phone.queue.uploadPass({ retryNow: true });
    expect(phone.uploads).toHaveLength(2);
  });

  test('practice video is backed up too', async () => {
    const s = phone.store.getState();
    const x = s.createSession('Serves', []);
    phone.files.set(`${x.id}/0`, 10 * MB);
    s.addSessionSegment(x.id, { index: 0, uri: 'file:///s.mp4', offset: 0, duration: 30 });
    s.mutateSession(x.id, (r) => ({ ...r, cloudCopy: 'keep' }));
    s.endSession(x.id);
    await phone.queue.uploadPass();
    expect(await db.files()).toEqual([`${ANN}/${x.id}/seg-0.mp4`]);
  });
});

describe('budget', () => {
  const fill = async (m: Match, size: number) => {
    phone.files.set(`${m.id}/0`, size);
    await db.put(`${ANN}/${m.id}/seg-0.mp4`, size);
    phone.store.getState().mutateMatch(m.id, (x) => ({ ...x, video: x.video.map((v) => ({ ...v, remotePath: `${ANN}/${m.id}/seg-0.mp4` })) }));
  };

  test('old copies nobody asked for make room; kept, shared and only copies never do', async () => {
    const [oldest, kept, shared, elsewhere, next] = [1, 2, 3, 4, 5].map((n) => record(phone, 1, 40 * MB, `2026-12-0${n}T10:00:00.000Z`));
    for (const m of [oldest, kept, shared, elsewhere]) await fill(m, 172 * MB);
    keep(phone, kept.id);
    phone.store.getState().mutateMatch(shared.id, (m) => ({ ...m, shareToken: 'f'.repeat(32) }));
    phone.files.delete(`${elsewhere.id}/0`);
    await backup(phone, next);
    const left = await db.files();
    expect(left).not.toContain(`${ANN}/${oldest.id}/seg-0.mp4`);
    for (const m of [kept, shared, elsewhere, next]) expect(left).toContain(`${ANN}/${m.id}/seg-0.mp4`);
    expect(match(phone, oldest.id).video[0].remotePath).toBeUndefined();
    expect(phone.files.has(`${oldest.id}/0`)).toBe(true);

    const more = record(phone, 4, 45 * MB);
    keep(phone, more.id);
    await phone.queue.uploadPass();
    expect(phone.queue.useUploads.getState()).toMatchObject({ state: 'full', message: expect.stringMatching(/^Cloud video is full: 556 MB of 700 MB used/) });
  });

  test('the server enforces the budget itself, per user, with separate room for pieces in transit', async () => {
    const can = async (uid: string, name: string) => (await db.as(uid, 'select can_store_video($1) as ok', [`${uid}/m/${name}`]))[0].ok;
    await db.put(`${ANN}/x/seg-0.mp4`, 700 * MB);
    expect(await can(ANN, 'seg-1.mp4')).toBe(false);
    expect(await can(ANN, 'seg-1.mp4.part-000')).toBe(true);
    expect(await can(BEN, 'seg-1.mp4')).toBe(true);
    const insert = () => db.as(ANN, `insert into storage.objects (bucket_id, name) values ('videos', $1)`, [`${ANN}/m/seg-1.mp4`]);
    await expect(insert()).rejects.toThrow('row-level security');
    await db.pg.query("insert into entitlements (user_id, plan, source) values ($1, 'plus', 'manual')", [ANN]);
    expect(await phone.cloud.storageSummary()).toMatchObject({ plan: 'plus', used: 700 * MB, limit: 50_000 * MB });
    expect(await can(ANN, 'seg-1.mp4')).toBe(true);
    await db.pg.query("update entitlements set expires_at = now() - interval '1 day'");
    expect(await phone.cloud.storageSummary()).toMatchObject({ plan: 'free', expiresAt: null });
  });

  test('nobody can give themselves a plan or see another one', async () => {
    await expect(db.as(ANN, "insert into entitlements (user_id, plan, source) values ($1, 'plus', 'manual')", [ANN])).rejects.toThrow('permission denied');
    await expect(db.as(ANN, 'update plans set video_bytes = 1')).rejects.toThrow('permission denied');
    await db.pg.query("insert into entitlements (user_id, plan, source) values ($1, 'plus', 'manual')", [BEN]);
    expect(await db.as(ANN, 'select * from entitlements')).toEqual([]);
    await expect(db.as(ANN, 'select plan_of($1)', [BEN])).rejects.toThrow('permission denied');
    await expect(db.as(null, 'select storage_summary()')).rejects.toThrow('permission denied');
  });
});

describe('freeing space on the phone', () => {
  test('refused until every part is in the cloud at the same size', async () => {
    const m = record(phone, 2);
    await expect(phone.cloud.freeUpDevice('match', m.id)).rejects.toThrow('isn’t fully backed up');
    await backup(phone, m);
    await db.put(`${ANN}/${m.id}/seg-1.mp4`, 3);
    await expect(phone.cloud.freeUpDevice('match', m.id)).rejects.toThrow('isn’t fully backed up');
    expect(phone.files.size).toBe(2);
    await backup(phone, m); // repairs the damaged part
    expect(await phone.cloud.freeUpDevice('match', m.id)).toBe(38 * MB);
    expect(phone.files.size).toBe(0);
    await expect(phone.cloud.removeFromCloud('match', m.id, 'none')).rejects.toThrow('only copy');
    await phone.cloud.removeFromCloud('match', m.id, 'none', { evenIfLastCopy: true });
    expect(await db.files()).toEqual([]);
  });

  test('removing a backup keeps the analysis and is not undone by the next pass or another device', async () => {
    const m = record(phone, 1);
    await backup(phone, m);
    await db.put(`${ANN}/${m.id}/vision.json`, 10);
    await phone.syncNow();
    const ipad = await newDevice(db, ANN);
    await ipad.syncNow();
    await phone.cloud.removeFromCloud('match', m.id, 'none');
    await phone.queue.uploadPass();
    await phone.syncNow();
    await ipad.syncNow();
    expect(await db.files()).toEqual([`${ANN}/${m.id}/vision.json`]);
    expect(match(ipad, m.id)).toMatchObject({ cloudCopy: 'none', video: [{ index: 0 }] });
    expect(match(ipad, m.id).video[0].remotePath).toBeUndefined();
  });
});

describe('deleting', () => {
  test('a deleted match leaves no video behind, even if the cloud part has to wait', async () => {
    const m = record(phone, 2);
    await backup(phone, m);
    await db.put(`${ANN}/${m.id}/vision.json`, 10);
    phone.store.getState().deleteMatch(m.id);
    phone.online = false;
    await phone.queue.emptyMediaTrash(ANN);
    expect(phone.files.size).toBe(0);
    expect(phone.store.getState().mediaTrash).toHaveLength(1);
    phone.online = true;
    await phone.queue.emptyMediaTrash(ANN);
    expect(await db.files()).toEqual([]);
    expect(phone.store.getState().mediaTrash).toEqual([]);
  });

  test('deleted on another device: this phone keeps its file for 30 days', async () => {
    const m = record(phone, 1);
    await phone.syncNow();
    const ipad = await newDevice(db, ANN);
    await ipad.syncNow();
    ipad.store.getState().deleteMatch(m.id);
    await ipad.syncNow();
    await phone.syncNow();
    await phone.queue.emptyMediaTrash(ANN);
    expect(phone.files.size).toBe(1);
    phone.store.getState().setMediaTrash((t) => t.map((x) => ({ ...x, localAfter: '2020-01-01T00:00:00Z' })));
    await phone.queue.emptyMediaTrash(ANN);
    expect(phone.files.size).toBe(0);
  });

  test('a recording that came back keeps its video', async () => {
    const m = record(phone, 1);
    phone.store.getState().deleteMatch(m.id);
    phone.store.getState().applyRemote({ matches: [m] });
    await phone.queue.emptyMediaTrash(ANN);
    expect(phone.files.size).toBe(1);
    expect(phone.store.getState().mediaTrash).toEqual([]);
  });
});

describe('sharing and account', () => {
  test('sharing asks for a backup; switching the link off is permanent', async () => {
    const m = record(phone, 1);
    const url = await phone.cloud.createShareLink(m);
    const token = url.split('/').pop() as string;
    expect(match(phone, m.id).cloudCopy).toBe('keep');
    expect((await db.as(null, 'select get_shared_match($1) as m', [token]))[0].m).not.toBeNull();
    await phone.cloud.revokeShareLink(m.id);
    expect((await db.as(null, 'select get_shared_match($1) as m', [token]))[0].m).toBeNull();
    expect(await phone.cloud.createShareLink(match(phone, m.id))).not.toBe(url);
  });

  test('deleting the account removes everything in the cloud, nobody else’s, and keeps the phone’s copy', async () => {
    const m = record(phone, 2);
    await backup(phone, m);
    await phone.syncNow();
    await db.put(`${BEN}/x/seg-0.mp4`, 1);
    await expect(db.as(ANN, 'select delete_my_account()')).rejects.toThrow('delete your video first');
    await phone.account.deleteAccount();
    expect(await db.files()).toEqual([`${BEN}/x/seg-0.mp4`]);
    expect((await db.pg.query('select id from auth.users')).rows).toEqual([{ id: BEN }]);
    expect((await db.pg.query('select id from matches')).rows).toEqual([]);
    expect(match(phone, m.id).video[0].remotePath).toBeUndefined();
    expect(phone.files.size).toBe(2);
    expect(phone.store.getState().sync.accountId).toBeNull();
  });

  test('erasing the device covers every account that used it', async () => {
    const m = record(phone, 1);
    phone.user = BEN;
    await phone.syncNow();
    record(phone, 1);
    expect(phone.files.has(`${m.id}/0`)).toBe(true);
    await phone.account.eraseDevice();
    await settle();
    expect(phone.files.size).toBe(0);
    expect([...phone.disk.keys()]).toEqual(['seam2:core']);
    expect(phone.store.getState().matches).toEqual({});
  });

  test('the export contains the records and is valid JSON', async () => {
    const m = record(phone, 1);
    const out = JSON.parse(phone.account.exportJson());
    expect(out).toMatchObject({ app: 'Seam', matches: [{ id: m.id }], opponents: [{ name: 'Alex' }] });
  });
});
