-- Seam Vision worker heartbeat, so the app can show "worker online / busy / offline".
-- Contains no personal data (no hostnames); readable by signed-in users, written only by
-- the worker with the secret key.

create table public.vision_workers (
  id text primary key check (char_length(id) <= 40),
  last_seen timestamptz not null default now(),
  status text not null default 'idle' check (status in ('idle', 'busy')),
  queued int not null default 0 check (queued >= 0),
  device text check (device in ('mps', 'cuda', 'cpu'))
);

alter table public.vision_workers enable row level security;

create policy "vision_workers: signed-in users can read" on public.vision_workers
  for select to authenticated using (true);
-- No insert/update/delete policies: only the worker (service role) writes.
