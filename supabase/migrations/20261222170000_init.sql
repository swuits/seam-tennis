-- Seam: initial schema.
-- The app is local-first. Each record is stored as a JSON document owned by one user,
-- synced with last-write-wins on updated_at. Row Level Security keeps every row private;
-- coach share links go through two narrow SECURITY DEFINER functions.

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  goals jsonb,
  settings jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: owner can read" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles: owner can insert" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles: owner can update" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Synced documents: matches, practice sessions, opponents
-- ---------------------------------------------------------------------------
create table public.matches (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  share_token text unique check (share_token is null or char_length(share_token) between 16 and 64),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index matches_user_updated_idx on public.matches (user_id, updated_at);

create table public.practice_sessions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index practice_user_updated_idx on public.practice_sessions (user_id, updated_at);

create table public.opponents (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index opponents_user_updated_idx on public.opponents (user_id, updated_at);

do $$
declare t text;
begin
  foreach t in array array['matches', 'practice_sessions', 'opponents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%1$s: owner can read" on public.%1$I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "%1$s: owner can insert" on public.%1$I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "%1$s: owner can update" on public.%1$I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "%1$s: owner can delete" on public.%1$I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Coach comments pinned to a moment of a match video
-- ---------------------------------------------------------------------------
create table public.match_comments (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  t real not null check (t >= 0 and t < 86400),
  author text not null check (char_length(author) between 1 and 60),
  body text not null check (char_length(body) between 1 and 1000),
  author_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index match_comments_match_idx on public.match_comments (match_id, created_at);

alter table public.match_comments enable row level security;

create policy "comments: match owner can read" on public.match_comments
  for select to authenticated
  using (exists (select 1 from public.matches m where m.id = match_id and m.user_id = (select auth.uid())));
create policy "comments: match owner can insert" on public.match_comments
  for insert to authenticated
  with check (exists (select 1 from public.matches m where m.id = match_id and m.user_id = (select auth.uid())));
create policy "comments: match owner can delete" on public.match_comments
  for delete to authenticated
  using (exists (select 1 from public.matches m where m.id = match_id and m.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- Share links: read a shared match and add a comment by token only.
-- ---------------------------------------------------------------------------
create function public.get_shared_match(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'match', m.data - 'shareToken',
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 't', c.t, 'author', c.author, 'body', c.body, 'createdAt', c.created_at) order by c.t)
      from public.match_comments c where c.match_id = m.id
    ), '[]'::jsonb)
  )
  from public.matches m
  where m.share_token = p_token and m.deleted = false and char_length(p_token) >= 16;
$$;

create function public.add_shared_comment(p_token text, p_t real, p_author text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match uuid;
  v_recent int;
  v_row public.match_comments;
begin
  if p_token is null or char_length(p_token) < 16 then
    raise exception 'invalid share link';
  end if;
  select id into v_match from public.matches where share_token = p_token and deleted = false;
  if v_match is null then
    raise exception 'invalid share link';
  end if;
  -- Light abuse control: at most 20 comments per match per minute.
  select count(*) into v_recent from public.match_comments
    where match_id = v_match and created_at > now() - interval '1 minute';
  if v_recent >= 20 then
    raise exception 'too many comments, try again in a minute';
  end if;
  insert into public.match_comments (match_id, t, author, body, author_id)
  values (v_match, p_t, btrim(p_author), btrim(p_body), auth.uid())
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 't', v_row.t, 'author', v_row.author, 'body', v_row.body, 'createdAt', v_row.created_at);
end;
$$;

revoke all on function public.get_shared_match(text) from public;
revoke all on function public.add_shared_comment(text, real, text, text) from public;
grant execute on function public.get_shared_match(text) to anon, authenticated;
grant execute on function public.add_shared_comment(text, real, text, text) to anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Video storage: private bucket, one folder per user ({user_id}/{match_id}/seg-N.ext)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

create policy "videos: owner can read" on storage.objects
  for select to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "videos: owner can upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "videos: owner can update" on storage.objects
  for update to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "videos: owner can delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
