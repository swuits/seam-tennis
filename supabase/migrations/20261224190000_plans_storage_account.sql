-- Plans, per-user video budgets and account deletion.

-- ---------------------------------------------------------------------------
-- Plans. No payments yet: everyone is on "free" unless an entitlement says otherwise.
-- ---------------------------------------------------------------------------
create table public.plans (
  id text primary key check (char_length(id) <= 20),
  label text not null,
  -- Backed-up video a user may keep.
  video_bytes bigint not null check (video_bytes >= 0),
  -- Pieces in transit to the Seam Vision worker (6 x 45 MB), deleted as they arrive.
  stream_bytes bigint not null check (stream_bytes >= 0)
);
alter table public.plans enable row level security;
create policy "plans: signed-in users can read" on public.plans for select to authenticated using (true);

-- Supabase's free tier holds 1 GB in total: 700 MB to keep + 283 MB in transit stays below it.
insert into public.plans (id, label, video_bytes, stream_bytes) values
  ('free', 'Free', 700000000, 283115520),
  ('plus', 'Plus', 50000000000, 283115520);

-- Who has a paid plan. Written only with the secret key (a store or payment webhook, or by hand).
create table public.entitlements (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null references public.plans (id),
  source text not null check (source in ('manual', 'app_store', 'play_store', 'web')),
  -- The store's id for the subscription, so renewals and refunds can be matched to it.
  external_id text unique check (char_length(external_id) <= 200),
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.entitlements enable row level security;
create policy "entitlements: owner can read" on public.entitlements for select to authenticated using ((select auth.uid()) = user_id);
-- No write policies, and no write grants either: nobody can upgrade themselves.
revoke insert, update, delete, truncate on public.entitlements, public.plans from anon, authenticated;

create function public.plan_of(p_user uuid)
returns public.plans
language sql
stable
security definer
set search_path = ''
as $$
  select p.* from public.plans p
  where p.id = coalesce((select e.plan from public.entitlements e where e.user_id = p_user and (e.expires_at is null or e.expires_at > now())), 'free');
$$;
revoke execute on function public.plan_of(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Video budget
-- ---------------------------------------------------------------------------
create function public.storage_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan public.plans;
  v_out jsonb;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  v_plan := public.plan_of(v_uid);
  with files as (
    select split_part(name, '/', 2) as owner, name ~ '\.part-\d+$' as streaming, coalesce((metadata ->> 'size')::bigint, 0) as size
    from storage.objects where bucket_id = 'videos' and name like v_uid::text || '/%'
  ), owners as (
    select owner, sum(size) as bytes from files where not streaming group by owner
  )
  select jsonb_build_object(
    'plan', v_plan.id, 'label', v_plan.label, 'limit', v_plan.video_bytes,
    'expiresAt', (select e.expires_at from public.entitlements e where e.user_id = v_uid and e.plan = v_plan.id),
    'used', coalesce((select sum(size) from files where not streaming), 0),
    'streaming', coalesce((select sum(size) from files where streaming), 0),
    'owners', coalesce((select jsonb_object_agg(owner, bytes) from owners), '{}'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;
revoke all on function public.storage_summary() from public, anon;
grant execute on function public.storage_summary() to authenticated;

-- Checked before an upload starts, when its size isn't known yet: a user can end up at most one
-- file (50 MB) over. Going over never deletes anything; it only stops new uploads.
create function public.can_store_video(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)
      < case when p_name ~ '\.part-\d+$' then (public.plan_of((select auth.uid()))).stream_bytes else (public.plan_of((select auth.uid()))).video_bytes end
  from storage.objects o
  where o.bucket_id = 'videos'
    and o.name like (select auth.uid())::text || '/%'
    and (o.name ~ '\.part-\d+$') = (p_name ~ '\.part-\d+$')
    and o.name <> p_name;
$$;
revoke all on function public.can_store_video(text) from public, anon;
grant execute on function public.can_store_video(text) to authenticated;

drop policy "videos: owner can upload" on storage.objects;
create policy "videos: owner can upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text and public.can_store_video(name));

-- ---------------------------------------------------------------------------
-- Delete my account (an App Store requirement). Every table cascades from auth.users.
-- Files can only be removed through the Storage API, so the app does that first; refusing here
-- means video can never be left behind with no owner.
-- ---------------------------------------------------------------------------
create function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'videos' and name like v_uid::text || '/%') then
    raise exception 'delete your video first' using errcode = '55000';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
