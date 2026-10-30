-- Planner database. Paste all of this into Supabase > SQL Editor > New query, then Run.
-- Safe to run more than once.

-- Everything the app knows (tasks, lists, folders, settings) as one document per user.
create table if not exists public.app_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- One row per device that has turned notifications on.
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Which reminders have already gone out, so none is sent twice.
create table if not exists public.sent_notifications (
  key text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);

alter table public.app_state enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.sent_notifications enable row level security;

-- Each user can only see and change their own rows. (The reminder sender uses the service key.)
drop policy if exists "own state" on public.app_state;
create policy "own state" on public.app_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own subscriptions" on public.push_subscriptions;
create policy "own subscriptions" on public.push_subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- An older copy of the app (one still open from before clients and projects existed) uploads without
-- them. Keep the saved ones, so an out-of-date tab can't wipe them. The current app always sends both keys.
create or replace function public.keep_crm()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not (new.data ? 'clients') and (old.data ? 'clients') then
    new.data := jsonb_set(new.data, '{clients}', old.data -> 'clients');
  end if;
  if not (new.data ? 'projects') and (old.data ? 'projects') then
    new.data := jsonb_set(new.data, '{projects}', old.data -> 'projects');
  end if;
  return new;
end $$;

drop trigger if exists keep_crm on public.app_state;
create trigger keep_crm before update on public.app_state
  for each row execute function public.keep_crm();

-- Live updates, so a change on the phone shows up on the laptop straight away.
do $$
begin
  alter publication supabase_realtime add table public.app_state;
exception when duplicate_object then null;
end $$;
