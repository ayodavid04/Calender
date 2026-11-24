-- ---------- Notes: spaces, project notes and the journal ----------
-- One row per note, kept out of app_state on purpose: app_state is one document every device uploads whole,
-- so notes written from the phone, the laptop and (later) agents would overwrite each other there, and it
-- would grow with every note. Here each note is its own row, and a device only pulls what changed.
-- Safe to run more than once.

create table if not exists public.notes (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Where it belongs. Any of these can be empty: a journal entry has no space.
  space_id text,          -- a list id: the list is now a space
  section_id text,        -- a section inside the space (Leads, Gold...), from the list's sections
  project_id text,
  part_id text,           -- a project's part (Feature id)
  task_id text,           -- the task it was written about, e.g. the block that just ended
  author text not null default 'me',   -- 'me', 'claude', or an agent's name
  kind text not null default 'note' check (kind in ('note', 'session', 'decision', 'evidence', 'agent', 'day')),
  title text,             -- a decision's short name
  body text not null default '',       -- the words as written. Never rewritten by an agent.
  tidy text,              -- Claude's write-up, shown under the words
  feeling text check (feeling in ('good', 'okay', 'stuck', 'drained')),
  day date,               -- the day a 'day' (end of day) entry is about
  images jsonb not null default '[]',  -- [{ "path": "<user>/<note>/<n>.jpg", "w": 1600, "h": 900 }]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz  -- a delete is kept as a mark, so other devices learn about it
);

-- Added 24 Nov 2026 night, after the table was first made.
alter table public.notes add column if not exists section_id text;

create index if not exists notes_user_updated on public.notes (user_id, updated_at);
create index if not exists notes_user_created on public.notes (user_id, created_at desc);

alter table public.notes enable row level security;
drop policy if exists "own notes" on public.notes;
create policy "own notes" on public.notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- The server stamps every change, so "what changed since" never depends on a device's clock.
create or replace function public.notes_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before insert or update on public.notes
  for each row execute function public.notes_touch();

do $$
begin
  alter publication supabase_realtime add table public.notes;
exception when duplicate_object then null;
end $$;

-- Pictures on notes: a private bucket, each user only reaches their own folder (<user id>/...).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notes', 'notes', false, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "own note images read" on storage.objects;
create policy "own note images read" on storage.objects
  for select to authenticated using (bucket_id = 'notes' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "own note images add" on storage.objects;
create policy "own note images add" on storage.objects
  for insert to authenticated with check (bucket_id = 'notes' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "own note images remove" on storage.objects;
create policy "own note images remove" on storage.objects
  for delete to authenticated using (bucket_id = 'notes' and (storage.foldername(name))[1] = auth.uid()::text);
