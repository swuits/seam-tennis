/**
 * The real migrations on a real Postgres (PGlite, in-process), behind just enough of the
 * supabase-js API for the code under test. Row Level Security, triggers, functions and grants all
 * behave as they do in production, which a hand-written fake would not.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as Pg from '@electric-sql/pglite';

// Provided by pgEnvironment.js: test files need `@jest-environment ./src/lib/__tests__/helpers/pgEnvironment.js`.
const { PGlite, types } = (globalThis as unknown as { __pglite: typeof Pg }).__pglite;

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations');

/** The parts of a Supabase project that exist before our migrations run. */
const PLATFORM = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, created_at timestamptz default now(), unique (bucket_id, name));
  alter table storage.objects enable row level security;
  grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`;

export type Role = 'anon' | 'authenticated' | 'service_role';
interface Reply {
  data: unknown;
  error: { message: string; code?: string } | null;
}

export class TestDb {
  /** Requests sent, and characters returned: used to measure traffic. */
  requests = 0;
  downloaded = 0;
  private constructor(readonly pg: Pg.PGlite) {}

  static async start(options: { upTo?: string } = {}): Promise<TestDb> {
    // Same number and time formats as the REST API: bigint as number, times as text.
    const pg = await PGlite.create({ parsers: { [types.INT8]: Number, [types.TIMESTAMPTZ]: (v: string) => new Date(v).toISOString() } });
    await pg.exec(PLATFORM);
    const db = new TestDb(pg);
    await db.migrate((f) => !options.upTo || f < options.upTo);
    return db;
  }

  async migrate(include: (file: string) => boolean): Promise<void> {
    for (const f of readdirSync(MIGRATIONS).sort().filter(include)) await this.pg.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
  }

  /** Empty every table, keeping the schema: much faster than a new database per test. */
  async reset(): Promise<void> {
    await this.pg.exec('truncate auth.users, storage.objects cascade');
    this.requests = 0;
    this.downloaded = 0;
  }

  async addUser(id: string, email = `${id}@example.com`): Promise<string> {
    await this.pg.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    return id;
  }

  /** Run one statement the way PostgREST does: in a transaction, as the caller's role. */
  async as(uid: string | null, sql: string, params: unknown[] = [], role: Role = uid ? 'authenticated' : 'anon'): Promise<Record<string, unknown>[]> {
    return this.pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
      await tx.exec(`set local role ${role}`);
      return (await tx.query<Record<string, unknown>>(sql, params)).rows;
    });
  }

  /** A finished upload, as the storage service records it. */
  async put(path: string, size: number): Promise<void> {
    await this.pg.query(`insert into storage.objects (bucket_id, name, metadata) values ('videos', $1, $2) on conflict (bucket_id, name) do update set metadata = excluded.metadata`, [path, JSON.stringify({ size })]);
  }

  async files(): Promise<string[]> {
    return (await this.pg.query<{ name: string }>('select name from storage.objects order by name')).rows.map((r) => r.name);
  }

  client(uid: () => string | null, online: () => boolean = () => true) {
    const send = async (sql: string, params: unknown[], single = false): Promise<Reply> => {
      if (!online()) return { data: null, error: { message: 'Network request failed' } };
      this.requests++;
      try {
        const rows = await this.as(uid(), sql, params);
        this.downloaded += JSON.stringify(rows).length;
        return { data: single ? (rows[0] ?? null) : rows, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message, code: (e as { code?: string }).code } };
      }
    };
    const ident = (s: string): string => s.split(',').map((c) => `"${c.trim()}"`).join(',');

    const from = (table: string) => {
      const where: string[] = [];
      const params: unknown[] = [];
      let action: { kind: 'select' | 'insert' | 'update' | 'delete' | 'upsert'; values?: Record<string, unknown> } = { kind: 'select' };
      let cols = '*';
      let tail = '';
      let single = false;
      const p = (v: unknown): string => `$${params.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v)}`;
      const run = (): Promise<Reply> => {
        const v = action.values ?? {};
        const keys = Object.keys(v);
        const filter = where.length ? ` where ${where.join(' and ')}` : '';
        const returning = ` returning ${cols === '*' ? '*' : ident(cols)}`;
        const insert = () => `insert into public.${table} (${keys.map(ident).join(',')}) values (${keys.map((k) => p(v[k])).join(',')})`;
        const sql = {
          select: () => `select ${cols === '*' ? '*' : ident(cols)} from public.${table}${filter}${tail}`,
          insert: () => insert() + returning,
          upsert: () => `${insert()} on conflict (id) do update set ${keys.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(',')}${returning}`,
          update: () => `update public.${table} set ${keys.map((k) => `${ident(k)} = ${p(v[k])}`).join(',')}${filter}${returning}`,
          delete: () => `delete from public.${table}${filter}${returning}`,
        }[action.kind]();
        return send(sql, params, single);
      };
      const q = {
        select: (c = '*') => ((cols = c), q),
        insert: (values: Record<string, unknown>) => ((action = { kind: 'insert', values }), q),
        upsert: (values: Record<string, unknown>) => ((action = { kind: 'upsert', values }), q),
        update: (values: Record<string, unknown>) => ((action = { kind: 'update', values }), q),
        delete: () => ((action = { kind: 'delete' }), q),
        eq: (c: string, v: unknown) => (where.push(`${ident(c)} = ${p(v)}`), q),
        gt: (c: string, v: unknown) => (where.push(`${ident(c)} > ${p(v)}`), q),
        in: (c: string, vs: unknown[]) => (where.push(`${ident(c)} in (${vs.map(p).join(',')})`), q),
        order: (c: string, o: { ascending?: boolean } = {}) => ((tail += ` order by ${ident(c)} ${o.ascending === false ? 'desc' : 'asc'}`), q),
        limit: (n: number) => ((tail += ` limit ${n}`), q),
        maybeSingle: () => ((single = true), q),
        single: () => ((single = true), q),
        then: <T>(ok: (r: Reply) => T, bad?: (e: unknown) => T) => run().then(ok, bad),
      };
      return q;
    };

    // Storage: rows in storage.objects, so the real policies decide what is allowed.
    const bucket = {
      createSignedUploadUrl: async (path: string) => {
        if (!online()) return { data: null, error: { message: 'Network request failed' } };
        this.requests++;
        try {
          await this.pg.transaction(async (tx) => {
            await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid() ?? '']);
            await tx.exec('set local role authenticated');
            await tx.query(`insert into storage.objects (bucket_id, name) values ('videos', $1) on conflict (bucket_id, name) do nothing`, [path]);
            await tx.rollback();
          });
        } catch (e) {
          return { data: null, error: { message: (e as Error).message } };
        }
        return { data: { signedUrl: `put:${path}`, token: path }, error: null };
      },
      list: async (folder: string) => {
        if (!online()) return { data: null, error: { message: 'Network request failed' } };
        const rows = await this.as(uid(), `select name, metadata from storage.objects where name like $1 || '/%' order by name`, [folder]);
        const out = new Map<string, { name: string; metadata: unknown }>();
        rows.forEach((r) => {
          const [head, ...rest] = String(r.name).slice(folder.length + 1).split('/');
          out.set(head, { name: head, metadata: rest.length ? null : r.metadata });
        });
        return { data: [...out.values()], error: null };
      },
      remove: async (paths: string[]) => {
        if (!online()) return { data: null, error: { message: 'Network request failed' } };
        return { data: await this.as(uid(), 'delete from storage.objects where name = any($1) returning name', [paths]), error: null };
      },
      createSignedUrl: async (p: string) => ({ data: { signedUrl: `get:${p}` } }),
    };

    return {
      from,
      storage: { from: () => bucket },
      rpc: async (fn: string, args: Record<string, unknown> = {}): Promise<Reply> => {
        const keys = Object.keys(args);
        const res = await send(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as out`, keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k])), true);
        return res.error ? res : { data: (res.data as { out: unknown }).out, error: null };
      },
      auth: {
        getSession: async () => ({ data: { session: uid() ? { user: { id: uid() }, access_token: 'jwt' } : null } }),
        getUser: async () => ({ data: { user: uid() ? { id: uid() } : null } }),
        signOut: async () => ({ error: null }),
      },
    };
  }
}
