-- Limits, so one account can't fill the database, the video storage or the analysis queue for
-- everyone. All far above normal use.

-- 1. Replacing an existing file obeys the video budget too (only new files were checked).
drop policy "videos: owner can update" on storage.objects;
create policy "videos: owner can update" on storage.objects
  for update to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text and public.can_store_video(name));

-- 2. Records: 4 MB each, and 100 MB (as stored) or 20,000 rows per user and table.
-- The REST API can write these tables without sync_push, so the check belongs on the tables.
create function public.limit_records()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows bigint;
  v_bytes bigint;
begin
  if octet_length(new.data::text) > 4000000 then
    raise exception 'record is too large' using errcode = '54000';
  end if;
  execute format('select count(*), coalesce(sum(pg_column_size(data)), 0) from public.%I where user_id = $1 and id <> $2', tg_table_name)
    into v_rows, v_bytes using new.user_id, new.id;
  -- Deleting must always be possible, also when full.
  if not new.deleted and (v_rows >= 20000 or v_bytes + pg_column_size(new.data) > 100000000) then
    raise exception 'account storage is full' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_records() from public, anon, authenticated;
create trigger matches_limit before insert or update of data on public.matches for each row execute function public.limit_records();
create trigger practice_limit before insert or update of data on public.practice_sessions for each row execute function public.limit_records();
create trigger opponents_limit before insert or update of data on public.opponents for each row execute function public.limit_records();

alter table public.profiles add constraint profiles_small check (
  octet_length(coalesce(goals::text, '')) <= 20000 and octet_length(coalesce(settings::text, '')) <= 20000
);

-- 3. Analysis jobs: 10 waiting or running and 50 a day per user. They run on one Mac.
create function public.limit_vision_jobs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 43));
  if octet_length(new.segments::text) > 2000000 or octet_length(coalesce(new.windows::text, '')) > 500000 then
    raise exception 'this analysis request is too large' using errcode = '54000';
  end if;
  if (select count(*) from public.vision_jobs j where j.user_id = new.user_id and j.status in ('queued', 'running')) >= 10
    or (select count(*) from public.vision_jobs j where j.user_id = new.user_id and j.created_at > now() - interval '1 day') >= 50 then
    raise exception 'too many analyses waiting, try again later' using errcode = '54000';
  end if;
  new.created_at := now();
  new.result_path := null; -- only the worker says where a result is
  return new;
end;
$$;
revoke execute on function public.limit_vision_jobs() from public, anon, authenticated;
create trigger vision_jobs_limit before insert on public.vision_jobs for each row execute function public.limit_vision_jobs();

-- 4. Comments: 1,000 per match, whoever writes them (20 per minute was the only limit).
create function public.limit_comments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.match_comments c where c.match_id = new.match_id) >= 1000 then
    raise exception 'this match has too many comments' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_comments() from public, anon, authenticated;
create trigger match_comments_limit before insert on public.match_comments for each row execute function public.limit_comments();
