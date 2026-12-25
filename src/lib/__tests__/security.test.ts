/**
 * Attacks on the database, run against the real rules.
 * @jest-environment ./src/lib/__tests__/helpers/pgEnvironment.js
 */
import { TestDb } from './helpers/pgSupabase';

jest.setTimeout(60_000);
const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const EVE = 'eeeeeeee-0000-4000-8000-000000000002';
const M = 'cccccccc-0000-4000-8000-000000000001';
const TOKEN = 'f'.repeat(32);
const TABLES = ['matches', 'practice_sessions', 'opponents'];

let db: TestDb;
beforeAll(async () => {
  db = await TestDb.start();
});
beforeEach(async () => {
  await db.reset();
  await db.addUser(ANN);
  await db.addUser(EVE);
  for (const t of TABLES) await db.pg.query(`insert into ${t} (id, user_id, data) values ($1, $2, '{"secret":1}')`, [M, ANN]);
  await db.put(`${ANN}/${M}/seg-0.mp4`, 10);
});
afterAll(() => db.pg.close());

test.each([['a stranger', null], ['another user', EVE]])('%s can neither read nor change someone’s data', async (_who, uid) => {
  for (const t of [...TABLES, 'profiles', 'match_comments', 'vision_jobs', 'entitlements']) expect(await db.as(uid, `select * from ${t} where to_jsonb(${t})::text like '%${ANN}%'`)).toEqual([]);
  for (const t of TABLES) {
    await db.as(uid, `update ${t} set data = '{}'`);
    await db.as(uid, `delete from ${t}`);
    await expect(db.as(uid, `insert into ${t} (id, user_id, data) values (gen_random_uuid(), $1, '{}')`, [ANN])).rejects.toThrow('row-level security');
    expect((await db.pg.query(`select data from ${t}`)).rows).toEqual([{ data: { secret: 1 } }]);
  }
  expect(await db.as(uid, 'select name from storage.objects')).toEqual([]);
  await db.as(uid, 'delete from storage.objects');
  await expect(db.as(uid, `insert into storage.objects (bucket_id, name) values ('videos', $1)`, [`${ANN}/${M}/seg-1.mp4`])).rejects.toThrow('row-level security');
  expect(await db.files()).toHaveLength(1);
});

test('a file cannot be moved into another account, or replaced when over budget', async () => {
  await db.put(`${EVE}/${M}/seg-0.mp4`, 10);
  await expect(db.as(EVE, 'update storage.objects set name = $1', [`${ANN}/${M}/seg-9.mp4`])).rejects.toThrow('row-level security');
  await db.put(`${EVE}/${M}/seg-1.mp4`, 700_000_000);
  await expect(db.as(EVE, `update storage.objects set metadata = '{}' where name like '%seg-0.mp4'`)).rejects.toThrow('row-level security');
});

test('records are limited in size, also without sync_push, and can be deleted when full', async () => {
  const insert = (size: number) => db.as(EVE, `insert into matches (id, user_id, data) values (gen_random_uuid(), $1, jsonb_build_object('x', repeat('a', $2)))`, [EVE, size]);
  await expect(insert(4_100_000)).rejects.toThrow('too large');
  await insert(1000);
  await db.pg.query(`insert into profiles (id) values ($1) on conflict do nothing`, [EVE]);
  await expect(db.as(EVE, `update profiles set settings = jsonb_build_object('x', repeat('a', 30000)) where id = $1`, [EVE])).rejects.toThrow('profiles_small');
  await db.pg.exec(`alter table matches disable trigger matches_limit; insert into matches (id, user_id, data) select gen_random_uuid(), '${EVE}', '{}' from generate_series(1, 20001); alter table matches enable trigger matches_limit;`);
  await expect(insert(10)).rejects.toThrow('storage is full');
  await db.as(EVE, `update matches set deleted = true, data = '{}' where user_id = $1`, [EVE]);
});

test('nobody can flood the analysis queue, or point a job at another result', async () => {
  const queue = () => db.as(EVE, `insert into vision_jobs (user_id, match_id, segments, result_path, created_at) values ($1, $2, '[{}]', $3, '2020-01-01') returning result_path`, [EVE, M, `${ANN}/${M}/vision.json`]);
  expect(await queue()).toEqual([{ result_path: null }]);
  for (let i = 1; i < 10; i++) await queue();
  await expect(queue()).rejects.toThrow('too many analyses');
  await db.pg.exec("update vision_jobs set status = 'done'");
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 10; k++) await queue();
    await db.pg.exec("update vision_jobs set status = 'done'");
  }
  await expect(queue()).rejects.toThrow('too many analyses');
});

test('a share link cannot be used to fill a match with comments', async () => {
  await db.pg.query('update matches set share_token = $1', [TOKEN]);
  await db.pg.query(`insert into match_comments (match_id, t, author, body, created_at) select $1, 1, 'x', 'y', now() - interval '1 hour' from generate_series(1, 1000)`, [M]);
  await expect(db.as(null, `select add_shared_comment($1, 1, 'Eve', 'hi')`, [TOKEN])).rejects.toThrow('too many comments');
});
