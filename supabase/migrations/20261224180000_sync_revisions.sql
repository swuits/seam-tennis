-- Sync that doesn't depend on device clocks.
--
-- Before: devices asked for "rows with updated_at later than my last sync", where updated_at was
-- written by whichever phone made the edit. An edit made offline and uploaded later carried an
-- old time, so other devices skipped it for ever; and uploads replaced the row unconditionally,
-- so a device with an old copy could wipe out newer work.
--
-- Now: the server stamps every write with an increasing revision. Devices ask for "revisions after N",
-- and an upload only succeeds if the device has seen the current revision. Otherwise it gets the
-- current copy back to merge. Additive: older app versions keep working unchanged.

create sequence public.sync_rev as bigint;
revoke all on sequence public.sync_rev from public, anon, authenticated;

alter table public.matches add column rev bigint not null default 0;
alter table public.practice_sessions add column rev bigint not null default 0;
alter table public.opponents add column rev bigint not null default 0;
alter table public.profiles add column rev bigint not null default 0;
-- Player profile (hand, level, rackets…) as one small document; `goals` already exists.
alter table public.profiles add column player jsonb
  check (player is null or (jsonb_typeof(player) = 'object' and octet_length(player::text) <= 20000));

update public.matches set rev = nextval('public.sync_rev');
update public.practice_sessions set rev = nextval('public.sync_rev');
update public.opponents set rev = nextval('public.sync_rev');
update public.profiles set rev = nextval('public.sync_rev');

create index matches_user_rev_idx on public.matches (user_id, rev);
create index practice_user_rev_idx on public.practice_sessions (user_id, rev);
create index opponents_user_rev_idx on public.opponents (user_id, rev);

-- The per-user lock makes one user's writes commit in revision order. Without it a device could
-- read revision 11 while revision 10 is still uncommitted, move its cursor past it and miss it.
create function public.stamp_rev()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := case when tg_table_name = 'profiles' then to_jsonb(new) ->> 'id' else to_jsonb(new) ->> 'user_id' end;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_user, 42));
  new.rev := nextval('public.sync_rev');
  return new;
end;
$$;
revoke execute on function public.stamp_rev() from public, anon, authenticated;

create trigger matches_rev before insert or update on public.matches for each row execute function public.stamp_rev();
create trigger practice_rev before insert or update on public.practice_sessions for each row execute function public.stamp_rev();
create trigger opponents_rev before insert or update on public.opponents for each row execute function public.stamp_rev();
create trigger profiles_rev before insert or update on public.profiles for each row execute function public.stamp_rev();

-- Upload a batch of records. SECURITY INVOKER: Row Level Security applies as usual.
-- p_rows: [{ id, data, deleted, updated_at, base_rev, share_token }]
--   base_rev = the revision this device last saw (null = believes the row is new).
-- Returns { before, results: [{ id, status, rev, ... }] }
--   applied  : saved, at `rev`
--   conflict : someone else changed it; `data`, `deleted`, `rev` hold the current copy
--   rejected : this row can't be saved (`reason`); the others still are
--   before   : the newest revision in the table before this call, so the device knows whether it
--              has seen everything and can skip re-downloading its own upload.
create function public.sync_push(p_table text, p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_before bigint;
  v_results jsonb := '[]'::jsonb;
  r jsonb;
  v_id uuid;
  v_rev bigint;
  v_data jsonb;
  v_deleted boolean;
  v_new bigint;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_table is null or p_table not in ('matches', 'practice_sessions', 'opponents') then
    raise exception 'unknown table' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'expected at most 100 rows' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 42));
  execute format('select coalesce(max(rev), 0) from public.%I where user_id = $1', p_table) into v_before using v_uid;

  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if octet_length((r -> 'data')::text) > 4000000 then
        raise exception 'record is too large';
      end if;
      v_id := (r ->> 'id')::uuid;
      v_rev := null;
      execute format('select rev, data, deleted from public.%I where id = $1 and user_id = $2', p_table)
        into v_rev, v_data, v_deleted using v_id, v_uid;

      if v_rev is not null and v_rev is distinct from (r ->> 'base_rev')::bigint then
        v_results := v_results || jsonb_build_object('id', v_id, 'status', 'conflict', 'rev', v_rev, 'data', v_data, 'deleted', v_deleted);
        continue;
      end if;

      if v_rev is null then
        execute format('insert into public.%I (id, user_id, data, deleted, updated_at) values ($1, $2, $3, $4, $5) returning rev', p_table)
          into v_new using v_id, v_uid, r -> 'data', coalesce((r ->> 'deleted')::boolean, false), coalesce((r ->> 'updated_at')::timestamptz, now());
      else
        -- A delete keeps the last contents, so the record can be restored for 30 days.
        execute format('update public.%I set data = case when $3 then data else $2 end, deleted = $3, updated_at = case when $3 then now() else $4 end where id = $1 returning rev', p_table)
          into v_new using v_id, r -> 'data', coalesce((r ->> 'deleted')::boolean, false), coalesce((r ->> 'updated_at')::timestamptz, now());
      end if;
      if p_table = 'matches' then
        -- A deleted match stops being shared straight away.
        update public.matches
          set share_token = case when deleted then null else nullif(r ->> 'share_token', '') end
          where id = v_id and share_token is distinct from (case when deleted then null else nullif(r ->> 'share_token', '') end)
          returning rev into v_rev;
        v_new := greatest(v_new, coalesce(v_rev, 0));
      end if;
      v_results := v_results || jsonb_build_object('id', v_id, 'status', 'applied', 'rev', v_new);
    exception when others then
      -- One bad record must never stop the rest from being backed up.
      v_results := v_results || jsonb_build_object('id', r ->> 'id', 'status', 'rejected', 'reason', left(sqlerrm, 200));
    end;
  end loop;
  return jsonb_build_object('before', v_before, 'results', v_results);
end;
$$;
revoke all on function public.sync_push(text, jsonb) from public, anon;
grant execute on function public.sync_push(text, jsonb) to authenticated;

-- Deleted records stay restorable for 30 days; after that only an empty marker remains, so a device
-- that was offline for months still learns about the delete.
create function public.purge_deleted_records()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  t text;
  n int;
  total int := 0;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  foreach t in array array['matches', 'practice_sessions', 'opponents'] loop
    execute format('update public.%I set data = ''{}''::jsonb where user_id = $1 and deleted and data <> ''{}''::jsonb and updated_at < now() - interval ''30 days''', t) using v_uid;
    get diagnostics n = row_count;
    total := total + n;
  end loop;
  return total;
end;
$$;
revoke all on function public.purge_deleted_records() from public, anon;
grant execute on function public.purge_deleted_records() to authenticated;

-- Share links showed more than the match page needs: file paths on the owner's phone and storage
-- paths containing the owner's account id. Send only what the page uses.
create or replace function public.get_shared_match(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'match', (m.data - 'shareToken' - 'revokedTokens' - 'cloudCopy' - 'opponentId' - 'clockStartMs')
      || jsonb_build_object('video', coalesce((
        select jsonb_agg(jsonb_build_object('index', v -> 'index', 'offset', v -> 'offset', 'duration', v -> 'duration', 'uri', '') order by (v ->> 'index')::int)
        from jsonb_array_elements(case when jsonb_typeof(m.data -> 'video') = 'array' then m.data -> 'video' else '[]'::jsonb end) v
      ), '[]'::jsonb)),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 't', c.t, 'author', c.author, 'body', c.body, 'createdAt', c.created_at) order by c.t)
      from public.match_comments c where c.match_id = m.id
    ), '[]'::jsonb)
  )
  from public.matches m
  where m.share_token = p_token and m.deleted = false and char_length(p_token) >= 16;
$$;
