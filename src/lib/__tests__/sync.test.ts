/**
 * Sync between simulated devices, against the real migrations on a real Postgres.
 * @jest-environment ./src/lib/__tests__/helpers/pgEnvironment.js
 */
import { DEFAULT_FORMAT, Match, Point } from '@/domain/types';
import { Device, newDevice, settle } from './helpers/device';
import { TestDb } from './helpers/pgSupabase';

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const BEN = 'bbbbbbbb-0000-4000-8000-000000000002';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Each simulated device loads its own copy of the app, on a real Postgres: seconds, not milliseconds, on a build server.
jest.setTimeout(60_000);

let db: TestDb;
beforeAll(async () => {
  db = await TestDb.start();
}, 30_000);
beforeEach(async () => {
  await db.reset();
  await db.addUser(ANN);
  await db.addUser(BEN);
});
afterAll(() => db.pg.close());

const newMatch = (d: Device, opponentName = 'Alex'): Match => d.on(() => d.store.getState().createMatch({ myName: 'Me', opponentName, format: DEFAULT_FORMAT }));
const point = (d: Device, id: string, winner: Point['winner'] = 'me'): void => d.on(() => d.store.getState().addPoint(id, { winner }));
const points = (d: Device, id: string): number | undefined => d.store.getState().matches[id]?.points.length;
const tick = () => new Promise((r) => setTimeout(r, 3)); // edits a few ms apart, as in real life

describe('two devices', () => {
  test('a new match reaches the other device, and nothing is left to send', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const m = newMatch(phone);
    point(phone, m.id);
    expect(phone.sync.unsyncedCount(phone.store.getState())).toBe(2); // match + opponent
    const r = await phone.syncNow();
    expect(r).toMatchObject({ pushed: 2, rejected: 0 });
    expect(phone.sync.unsyncedCount(phone.store.getState())).toBe(0);
    await ipad.syncNow();
    expect(points(ipad, m.id)).toBe(1);
    expect(ipad.sync.unsyncedCount(ipad.store.getState())).toBe(0);
    expect(await phone.syncNow()).toMatchObject({ pushed: 0, pulled: 0 });
  });

  test('an edit made offline and uploaded late still reaches a device that synced in between', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    phone.online = false;
    const m = newMatch(phone);
    await expect(phone.syncNow()).rejects.toThrow('Network request failed');
    await tick();
    await ipad.syncNow(); // later than the edit, earlier than its upload
    phone.online = true;
    await phone.syncNow();
    await ipad.syncNow();
    expect(ipad.store.getState().matches[m.id]).toBeDefined();
  });

  test.each([-2 * DAY, 2 * DAY])('a device clock wrong by %d ms loses nothing', async (skew) => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    phone.clockSkew = skew;
    const m = newMatch(phone);
    await phone.syncNow();
    await ipad.syncNow();
    point(ipad, m.id);
    await ipad.syncNow();
    await phone.syncNow();
    expect(points(phone, m.id)).toBe(1);
    point(phone, m.id);
    await phone.syncNow();
    await ipad.syncNow();
    expect(points(ipad, m.id)).toBe(2);
    expect(ipad.store.getState().conflicts).toEqual([]);
  });

  test('an old copy can never overwrite newer work; the losing version is kept and can be restored', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const m = newMatch(phone);
    await phone.syncNow();
    await ipad.syncNow();
    // The iPad scores a point offline; then the phone scores three.
    point(ipad, m.id, 'opp');
    await tick();
    for (let i = 0; i < 3; i++) point(phone, m.id);
    await phone.syncNow();
    await ipad.syncNow();
    expect(points(ipad, m.id)).toBe(3);
    expect(ipad.store.getState().conflicts).toHaveLength(1);

    ipad.store.getState().restoreConflict(0);
    expect(points(ipad, m.id)).toBe(1);
    expect(ipad.store.getState().conflicts).toHaveLength(1); // the replaced one, so it can be undone
    await ipad.syncNow();
    await phone.syncNow();
    expect(points(phone, m.id)).toBe(1);
    ipad.store.getState().dismissConflict(0);
    expect(ipad.store.getState().conflicts).toEqual([]);
  });

  test('both changed the same match: the newest score wins, video and share link from both survive', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const m = newMatch(phone);
    await phone.syncNow();
    await ipad.syncNow();
    phone.store.getState().addMatchSegment(m.id, { index: 0, uri: 'file:///p0.mp4', offset: 0, duration: 60, remotePath: 'x/seg-0.mp4', cloudAt: '2026-12-24T10:00:00Z' });
    await phone.syncNow();
    await tick();
    ipad.store.getState().mutateMatch(m.id, (x) => ({ ...x, shareToken: 'c'.repeat(32), updatedAt: new Date().toISOString() }));
    point(ipad, m.id);
    await ipad.syncNow();
    await phone.syncNow();
    for (const d of [phone, ipad]) {
      const x = d.store.getState().matches[m.id];
      expect(x.points).toHaveLength(1);
      expect(x.video[0]).toMatchObject({ remotePath: 'x/seg-0.mp4', duration: 60 });
      expect(x.shareToken).toBe('c'.repeat(32));
    }
    expect((await db.as(ANN, 'select share_token from matches'))[0].share_token).toBe('c'.repeat(32));
  });

  test('two devices scoring at the same time settle on the same match', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const m = newMatch(phone);
    await phone.syncNow();
    await ipad.syncNow();
    for (let i = 0; i < 4; i++) {
      point(phone, m.id);
      point(ipad, m.id, 'opp');
      await Promise.all([phone.syncNow(), ipad.syncNow()]);
    }
    await phone.syncNow();
    await ipad.syncNow();
    await phone.syncNow();
    expect(phone.store.getState().matches[m.id].points).toEqual(ipad.store.getState().matches[m.id].points);
    expect(phone.sync.unsyncedCount(phone.store.getState())).toBe(0);
  });

  test('the same opponent added on both devices becomes one', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const a = newMatch(phone, 'Alex');
    await tick();
    const b = newMatch(ipad, 'alex ');
    for (const d of [phone, ipad, phone, ipad]) await d.syncNow();
    for (const d of [phone, ipad]) {
      const s = d.store.getState();
      expect(Object.keys(s.opponents)).toHaveLength(1);
      expect(s.matches[a.id].opponentId).toBe(Object.keys(s.opponents)[0]);
      expect(s.matches[b.id].opponentId).toBe(Object.keys(s.opponents)[0]);
    }
  });
});

describe('deleting', () => {
  test('a delete reaches other devices, stops sharing, and can be restored', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const m = newMatch(phone);
    point(phone, m.id);
    phone.store.getState().mutateMatch(m.id, (x) => ({ ...x, shareToken: 'd'.repeat(32), updatedAt: new Date(Date.now() + 5).toISOString() }));
    await phone.syncNow();
    await ipad.syncNow();
    ipad.store.getState().deleteMatch(m.id);
    await ipad.syncNow();
    expect(ipad.store.getState().tombstones).toEqual([]);
    expect((await db.as(null, 'select get_shared_match($1) as m', ['d'.repeat(32)]))[0].m).toBeNull();
    await phone.syncNow();
    expect(phone.store.getState().matches[m.id]).toBeUndefined();
    // The phone may hold the only recording: it waits 30 days before removing it.
    expect(Date.parse(phone.store.getState().mediaTrash[0].localAfter)).toBeGreaterThan(Date.now() + 29 * DAY);

    const deleted = await phone.sync.listDeleted();
    expect(deleted.map((d) => d.record.id)).toEqual([m.id]);
    await phone.sync.restoreDeleted(deleted[0]);
    expect(phone.store.getState().mediaTrash).toEqual([]);
    await ipad.syncNow();
    expect(points(ipad, m.id)).toBe(1);
  });

  test('points scored offline survive a delete made on another device', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    const m = newMatch(phone);
    await phone.syncNow();
    await ipad.syncNow();
    await tick();
    point(phone, m.id);
    ipad.store.getState().deleteMatch(m.id);
    await ipad.syncNow();
    await phone.syncNow();
    await ipad.syncNow();
    expect(points(phone, m.id)).toBe(1);
    expect(points(ipad, m.id)).toBe(1);
  });

  test('something created and deleted offline is never uploaded', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    phone.store.getState().deleteMatch(m.id);
    await phone.syncNow();
    expect(await db.as(ANN, 'select id from matches')).toEqual([]);
    expect(phone.store.getState().tombstones).toEqual([]);
  });

  test('contents are erased for good after 30 days, but the delete is still remembered', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    await phone.syncNow();
    phone.store.getState().deleteMatch(m.id);
    await phone.syncNow();
    await db.pg.query("update matches set updated_at = now() - interval '31 days'");
    await db.as(ANN, 'select purge_deleted_records()');
    expect(await db.as(ANN, 'select deleted, data from matches')).toEqual([{ deleted: true, data: {} }]);
    expect(await phone.sync.listDeleted()).toEqual([]);
  });
});

describe('interruptions', () => {
  test('the reply to an upload is lost: no duplicate, no false conflict', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    phone.rpcReplyLost = true;
    await expect(phone.syncNow()).rejects.toThrow('Network');
    phone.rpcReplyLost = false;
    await tick();
    point(phone, m.id);
    phone.store.getState().undoPoint(m.id);
    point(phone, m.id, 'opp');
    await phone.syncNow();
    expect(points(phone, m.id)).toBe(1);
    expect(phone.store.getState().conflicts).toEqual([]);
    expect((await db.as(ANN, "select jsonb_array_length(data->'points') as n from matches"))[0].n).toBe(1);
  });

  test('a point scored while a sync is running is sent by the next one', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    const running = phone.syncNow();
    await tick();
    point(phone, m.id);
    const after = phone.syncNow(); // queued behind the first
    await Promise.all([running, after]);
    expect((await db.as(ANN, "select jsonb_array_length(data->'points') as n from matches"))[0].n).toBe(1);
  });

  test('restarting the app continues from what was saved', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    await phone.syncNow();
    await settle();
    const restarted = await newDevice(db, ANN, phone.disk);
    expect(restarted.store.getState().matches[m.id]).toBeDefined();
    expect(await restarted.syncNow()).toMatchObject({ pushed: 0, pulled: 0 });
  });

  test('a phone restored from an old backup catches up instead of undoing newer work', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    await phone.syncNow();
    await settle();
    const backup = new Map(phone.disk);
    await tick();
    point(phone, m.id);
    await phone.syncNow();
    const restored = await newDevice(db, ANN, backup);
    expect(points(restored, m.id)).toBe(0);
    await restored.syncNow();
    expect(points(restored, m.id)).toBe(1);
  });

  test('one record the server refuses does not block the others, and is reported', async () => {
    const phone = await newDevice(db, ANN);
    const good = newMatch(phone);
    phone.store.getState().applyRemote({ matches: [{ ...good, id: 'not-a-uuid', opponentId: undefined }] });
    const r = await phone.syncNow();
    expect(r.rejected).toBe(1);
    expect(await db.as(ANN, 'select id from matches')).toEqual([{ id: good.id }]);
    expect(phone.store.getState().sync.records['not-a-uuid'].rejected?.reason).toContain('uuid');
    expect(phone.store.getState().matches['not-a-uuid']).toBeDefined();
  });

  test('more than one page of history arrives in full', async () => {
    await db.pg.query(
      `insert into matches (id, user_id, data) select ('00000000-0000-4000-9000-' || lpad(i::text, 12, '0'))::uuid, $1,
       jsonb_build_object('id', '00000000-0000-4000-9000-' || lpad(i::text, 12, '0'), 'points', '[]'::jsonb, 'format', '{}'::jsonb, 'updatedAt', '2026-01-01T00:00:00Z', 'createdAt', '2026-01-01T00:00:00Z', 'opponentName', 'A', 'video', '[]'::jsonb, 'comments', '[]'::jsonb)
       from generate_series(1, 1250) i`,
      [ANN],
    );
    const phone = await newDevice(db, ANN);
    expect((await phone.syncNow()).pulled).toBe(1250);
    expect(Object.keys(phone.store.getState().matches)).toHaveLength(1250);
  });

  test('unreadable rows are skipped without stopping sync', async () => {
    await db.pg.query(`insert into matches (id, user_id, data) values (gen_random_uuid(), $1, '{"points":"nope"}')`, [ANN]);
    const phone = await newDevice(db, ANN);
    await phone.syncNow();
    expect(phone.store.getState().matches).toEqual({});
  });

  test('an un-migrated server pauses sync with a clear message and keeps everything', async () => {
    const old = await TestDb.start({ upTo: '20261224' });
    await old.addUser(ANN);
    const phone = await newDevice(old, ANN);
    const m = newMatch(phone);
    await expect(phone.syncNow()).rejects.toThrow('paused until the server is updated');
    expect(phone.store.getState().matches[m.id]).toBeDefined();
    await old.pg.close();
  });
});

describe('accounts', () => {
  test('matches recorded before signing up join the first account', async () => {
    const phone = await newDevice(db, null);
    const m = newMatch(phone);
    await expect(phone.syncNow()).rejects.toThrow('Sign in');
    phone.user = ANN;
    await phone.syncNow();
    expect(await db.as(ANN, 'select id from matches')).toEqual([{ id: m.id }]);
  });

  test("a second account on the same phone never mixes with the first, and nobody's unsynced work is lost", async () => {
    const phone = await newDevice(db, ANN);
    const synced = newMatch(phone, 'Alex');
    await phone.syncNow();
    const unsynced = newMatch(phone, 'Casey');
    phone.store.getState().setSettings({ myName: 'Ann' });

    phone.user = BEN;
    await phone.syncNow();
    expect(phone.store.getState().matches).toEqual({});
    expect(phone.store.getState().settings.myName).toBe('');
    const bens = newMatch(phone, 'Dana');
    await phone.syncNow();
    expect(await db.as(BEN, 'select id from matches')).toEqual([{ id: bens.id }]);
    await settle();

    const reopened = await newDevice(db, ANN, phone.disk);
    await reopened.syncNow();
    expect(Object.keys(reopened.store.getState().matches).sort()).toEqual([synced.id, unsynced.id].sort());
    expect(reopened.store.getState().settings.myName).toBe('Ann');
    expect(await db.as(ANN, 'select id from matches')).toHaveLength(2);
  });

  test("a user can't read or overwrite someone else's records", async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    await phone.syncNow();
    expect(await db.as(BEN, 'select id from matches')).toEqual([]);
    const reply = (await db.as(BEN, 'select sync_push($1, $2) as r', ['matches', JSON.stringify([{ id: m.id, data: {}, base_rev: 1 }])]))[0].r;
    expect((reply as { results: { status: string }[] }).results[0].status).toBe('rejected');
    await expect(db.as(null, 'select sync_push($1, $2)', ['matches', '[]'])).rejects.toThrow('permission denied');
    await expect(db.as(ANN, 'select sync_push($1, $2)', ['profiles', '[]'])).rejects.toThrow('unknown table');
  });
});

describe('profile', () => {
  test('goals, name and equipment follow the account; the newest edit wins', async () => {
    const [phone, ipad] = [await newDevice(db, ANN), await newDevice(db, ANN)];
    phone.store.getState().setPlayer({ hand: 'left', rackets: [{ id: 'r1', name: 'Blade 98', tensionKg: 24 }] });
    phone.store.getState().setSettings({ myName: 'Ann', theme: 'dark' });
    phone.store.getState().setGoals({ weeklyMatches: 4 });
    await phone.syncNow();
    await ipad.syncNow();
    const s = ipad.store.getState();
    expect(s.player).toMatchObject({ hand: 'left', rackets: [{ name: 'Blade 98' }] });
    expect(s.settings).toMatchObject({ myName: 'Ann', theme: 'light' }); // the look belongs to the device
    expect(s.goals.weeklyMatches).toBe(4);
    await tick();
    ipad.store.getState().setPlayer({ hand: 'right' });
    await ipad.syncNow();
    await phone.syncNow();
    expect(phone.store.getState().player.hand).toBe('right');
  });
});

describe('upgrading from the time-based sync', () => {
  const legacyDisk = (matches: Match[], lastSyncAt: string) =>
    new Map([['seam-store-v1', JSON.stringify({ version: 1, state: { matches: Object.fromEntries(matches.map((m) => [m.id, m])), sessions: {}, opponents: {}, tombstones: [], settings: { myName: 'Ann' }, lastSyncAt, vision: {} } })]]);
  const old = (n: number, updatedAt: string, opponentName = 'Alex'): Match => ({ id: `cccccccc-0000-4000-8000-00000000000${n}`, kind: 'singles', myName: 'Me', opponentName, format: DEFAULT_FORMAT, firstServer: 'me', points: [], status: 'live', createdAt: updatedAt, updatedAt, video: [], comments: [] });
  const insert = (m: Match, deleted = false) => db.pg.query('insert into matches (id, user_id, data, deleted, updated_at) values ($1, $2, $3, $4, $5)', [m.id, ANN, JSON.stringify(m), deleted, m.updatedAt]);

  test('keeps local edits, takes newer cloud copies, honours deletes, and finds what the old sync skipped', async () => {
    const last = '2026-12-20T00:00:00.000Z';
    const [same, edited, stale, gone, skipped] = [1, 2, 3, 4, 5].map((n) => old(n, '2026-12-01T00:00:00.000Z'));
    for (const m of [same, edited, skipped]) await insert(m);
    await insert({ ...stale, opponentName: 'Newer', updatedAt: '2026-12-21T00:00:00.000Z' });
    await insert(gone, true);
    const phone = await newDevice(db, ANN, legacyDisk([same, { ...edited, opponentName: 'Edited', updatedAt: '2026-12-22T00:00:00.000Z' }, stale, gone], last));
    await phone.syncNow();
    const s = phone.store.getState();
    expect(s.matches[same.id]).toBeDefined();
    expect(s.matches[edited.id].opponentName).toBe('Edited');
    expect(s.matches[stale.id].opponentName).toBe('Newer');
    expect(s.matches[gone.id]).toBeUndefined();
    expect(s.matches[skipped.id]).toBeDefined();
    expect(s.conflicts).toEqual([]);
    expect(phone.disk.has('seam-store-v1')).toBe(false);
    expect((await db.as(ANN, "select data->>'opponentName' as n from matches where id = $1", [edited.id]))[0].n).toBe('Edited');
  });
});

describe('traffic', () => {
  test('scoring a live match does not re-download the match after each upload', async () => {
    const phone = await newDevice(db, ANN);
    const m = newMatch(phone);
    for (let i = 0; i < 20; i++) point(phone, m.id, i % 2 ? 'me' : 'opp');
    await phone.syncNow();
    db.downloaded = 0;
    for (let i = 0; i < 5; i++) {
      await tick();
      point(phone, m.id, i % 2 ? 'me' : 'opp');
      expect((await phone.syncNow()).pulled).toBe(0);
    }
    expect(db.downloaded / 5).toBeLessThan(600); // characters per sync; the match itself is several KB
  });
});

describe('coach notes', () => {
  test('arrive for shared matches, and do not count as an unsent change', async () => {
    const phone = await newDevice(db, ANN);
    const token = 'e'.repeat(32);
    const m = newMatch(phone);
    phone.store.getState().addMatchSegment(m.id, { index: 0, uri: 'file:///var/mobile/secret.mp4', offset: 0, duration: 9, remotePath: `${ANN}/x/seg-0.mp4` });
    phone.store.getState().mutateMatch(m.id, (x) => ({ ...x, shareToken: token, updatedAt: new Date(Date.now() + 5).toISOString() }));
    await phone.syncNow();
    await db.as(null, 'select add_shared_comment($1, 12, $2, $3)', [token, 'Coach', 'Watch the toss']);
    await phone.syncNow();
    expect(phone.store.getState().matches[m.id].comments).toMatchObject([{ author: 'Coach', body: 'Watch the toss', t: 12 }]);
    const before = phone.store.getState().matches[m.id];
    await phone.syncNow();
    expect(phone.store.getState().matches[m.id]).toBe(before);
    expect(phone.sync.unsyncedCount(phone.store.getState())).toBe(0);
    // The public link shows no account id and no file paths.
    const shared = JSON.stringify((await db.as(null, 'select get_shared_match($1) as m', [token]))[0].m);
    expect(shared).not.toContain(ANN);
    expect(shared).not.toContain('secret');
    expect(shared).toContain('Watch the toss');
  });
});

test('an answer the app cannot read becomes a plain sentence, and the change stays queued', async () => {
  const phone = await newDevice(db, ANN);
  const m = phone.store.getState().createMatch({ myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT });
  await db.pg.exec("alter function public.sync_push(text, jsonb) rename to sync_push_real; create function public.sync_push(p_table text, p_rows jsonb) returns jsonb language sql as $$ select '{\"hello\":1}'::jsonb $$; grant execute on function public.sync_push(text, jsonb) to authenticated;");
  try {
    await expect(phone.syncNow()).rejects.toThrow('doesn’t understand');
  } finally {
    await db.pg.exec('drop function public.sync_push(text, jsonb); alter function public.sync_push_real(text, jsonb) rename to sync_push;');
  }
  await phone.syncNow();
  expect((await db.pg.query('select id from matches')).rows).toEqual([{ id: m.id }]);
});
