-- Seam Vision: analysis jobs queued by the app and processed by the vision worker.
-- The app may create and read its own jobs; only the worker (secret key) updates them.

create table public.vision_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  match_id uuid not null,
  segments jsonb not null check (jsonb_typeof(segments) = 'array' and jsonb_array_length(segments) between 1 and 200),
  windows jsonb check (windows is null or jsonb_typeof(windows) = 'array'),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'error')),
  progress real not null default 0 check (progress between 0 and 1),
  message text check (char_length(message) <= 500),
  result_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vision_jobs_status_idx on public.vision_jobs (status, created_at);
create index vision_jobs_user_match_idx on public.vision_jobs (user_id, match_id, created_at desc);

alter table public.vision_jobs enable row level security;

create policy "vision_jobs: owner can read" on public.vision_jobs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "vision_jobs: owner can queue" on public.vision_jobs
  for insert to authenticated with check ((select auth.uid()) = user_id and status = 'queued' and progress = 0);
create policy "vision_jobs: owner can delete" on public.vision_jobs
  for delete to authenticated using ((select auth.uid()) = user_id);
-- No update policy: only the worker (service role, bypasses RLS) moves jobs through their states.

-- Results are JSON files stored next to the video: {user_id}/{match_id}/vision.json
update storage.buckets
set allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm', 'application/json']
where id = 'videos';
