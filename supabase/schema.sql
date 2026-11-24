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

-- ---------- Messages: Instagram and Facebook DMs to Travinyx ----------
-- Kept out of app_state on purpose: the webhook writes here while the app is open, and app_state is one
-- document that the app uploads whole, so a message written into it could be overwritten a moment later.

-- One row per person who has messaged (or been messaged by) one of the user's accounts.
create table if not exists public.inbox_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel text not null check (channel in ('ig', 'fb')),
  -- The user's own account the message came to: the Facebook Page id or the Instagram account id.
  account_id text not null,
  -- The other person: their Page-scoped id (Messenger) or Instagram-scoped id.
  external_user_id text not null,
  name text,
  username text,
  status text not null default 'new' check (status in ('new', 'replied', 'lead', 'archived')),
  -- A client in app_state, once "Make client" has been used.
  client_id text,
  last_message_at timestamptz not null default now(),
  last_direction text not null default 'in' check (last_direction in ('in', 'out')),
  last_text text,
  created_at timestamptz not null default now(),
  unique (user_id, channel, external_user_id)
);

create index if not exists inbox_threads_newest on public.inbox_threads (user_id, last_message_at desc);

-- Every message in and out. Echoes (what the user sent from Instagram or Messenger) are stored as 'out'.
create table if not exists public.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.inbox_threads (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Meta's message id. Meta resends when it isn't sure a delivery landed, so this is what stops doubles.
  mid text not null,
  direction text not null check (direction in ('in', 'out')),
  text text,
  attachments jsonb not null default '[]'::jsonb,
  sent_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (user_id, mid)
);

create index if not exists inbox_messages_thread on public.inbox_messages (thread_id, sent_at);

alter table public.inbox_threads enable row level security;
alter table public.inbox_messages enable row level security;

-- The user reads their own messages and can change a thread's status and client. Only the webhook
-- (service key) writes messages.
revoke all on public.inbox_threads, public.inbox_messages from anon, authenticated;
grant select on public.inbox_threads, public.inbox_messages to authenticated;
grant update (status, client_id) on public.inbox_threads to authenticated;
grant all on public.inbox_threads, public.inbox_messages to service_role;

drop policy if exists "own threads" on public.inbox_threads;
create policy "own threads" on public.inbox_threads
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "own threads update" on public.inbox_threads;
create policy "own threads update" on public.inbox_threads
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own messages" on public.inbox_messages;
create policy "own messages" on public.inbox_messages
  for select to authenticated using ((select auth.uid()) = user_id);

-- Files one message under its thread in one go, so two messages arriving together can't trip over each
-- other. A message already stored (same mid) changes nothing. Returns whether it was new.
create or replace function public.inbox_receive(
  p_user_id uuid,
  p_channel text,
  p_account_id text,
  p_contact_id text,
  p_mid text,
  p_direction text,
  p_text text,
  p_attachments jsonb,
  p_sent_at timestamptz,
  -- What the conversation list shows: the text, or "Sent a photo".
  p_preview text
)
returns table (thread_id uuid, inserted boolean, name text, username text, client_id text)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_thread uuid;
  v_message uuid;
begin
  insert into public.inbox_threads as t (user_id, channel, account_id, external_user_id, last_message_at, last_direction, last_text)
  values (p_user_id, p_channel, p_account_id, p_contact_id, p_sent_at, p_direction, left(p_preview, 200))
  on conflict (user_id, channel, external_user_id) do update set account_id = excluded.account_id
  returning t.id into v_thread;

  insert into public.inbox_messages (thread_id, user_id, mid, direction, text, attachments, sent_at)
  values (v_thread, p_user_id, p_mid, p_direction, p_text, coalesce(p_attachments, '[]'::jsonb), p_sent_at)
  on conflict (user_id, mid) do nothing
  returning id into v_message;

  -- Only the newest message decides the preview and whether it's waiting on a reply, so a late
  -- redelivery of an old message doesn't flip it back.
  if v_message is not null then
    update public.inbox_threads t set
      status = case
        when p_sent_at < t.last_message_at then t.status
        when p_direction = 'in' and t.status in ('replied', 'archived') then 'new'
        when p_direction = 'out' and t.status = 'new' then 'replied'
        else t.status
      end,
      last_direction = case when p_sent_at >= t.last_message_at then p_direction else t.last_direction end,
      last_text = case when p_sent_at >= t.last_message_at then left(p_preview, 200) else t.last_text end,
      last_message_at = greatest(t.last_message_at, p_sent_at)
    where t.id = v_thread;
  end if;

  return query
    select t.id, v_message is not null, t.name, t.username, t.client_id
    from public.inbox_threads t where t.id = v_thread;
end $$;

revoke execute on function public.inbox_receive(uuid, text, text, text, text, text, text, jsonb, timestamptz, text) from public, anon, authenticated;
grant execute on function public.inbox_receive(uuid, text, text, text, text, text, text, jsonb, timestamptz, text) to service_role;

-- New messages show up on screen as they arrive.
do $$
begin
  alter publication supabase_realtime add table public.inbox_threads;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.inbox_messages;
exception when duplicate_object then null;
end $$;

-- ---------- Slim reads for the reminder sender and desk widget (also in slim.sql) ----------
create or replace function public.planner_slim(
  p_widget_key text default null,
  p_days_back int default 1,
  p_days_ahead int default 1,
  -- How far ahead to include open countdown tasks; null = all of them.
  p_countdown_ahead int default null
)
returns table (user_id uuid, data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select a.user_id, a.data,
      (now() at time zone coalesce(nullif(a.data -> 'settings' ->> 'timeZone', ''), 'Europe/London'))::date as today
    from public.app_state a
    where p_widget_key is null or a.data -> 'settings' ->> 'widgetKey' = p_widget_key
  )
  select b.user_id, jsonb_build_object(
    'settings', coalesce(b.data -> 'settings', '{}'::jsonb),
    'lists', coalesce(b.data -> 'lists', '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(
        (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
           from jsonb_each(t) e
           where e.key in ('id', 'title', 'day', 'time', 'duration', 'status', 'kind', 'routineId', 'priority',
                           'nag', 'ackAt', 'reminders', 'countdown', 'listId'))
        || case when jsonb_typeof(t -> 'checklist') = 'array' and jsonb_array_length(t -> 'checklist') > 0
             then jsonb_build_object('checklist',
               (select jsonb_agg(jsonb_build_object('done', c -> 'done')) from jsonb_array_elements(t -> 'checklist') c))
             else '{}'::jsonb end)
      from jsonb_array_elements(b.data -> 'tasks') t
      where (t ->> 'day' between to_char(b.today - p_days_back, 'YYYY-MM-DD') and to_char(b.today + p_days_ahead, 'YYYY-MM-DD'))
         or (coalesce((t ->> 'countdown')::boolean, false)
             and t ->> 'status' = 'todo'
             and t ->> 'day' >= to_char(b.today - p_days_back, 'YYYY-MM-DD')
             and (p_countdown_ahead is null or t ->> 'day' <= to_char(b.today + p_countdown_ahead, 'YYYY-MM-DD')))
    ), '[]'::jsonb)
  )
  from base b;
$$;

revoke execute on function public.planner_slim(text, int, int, int) from public, anon, authenticated;
grant execute on function public.planner_slim(text, int, int, int) to service_role;

-- Notes, note pictures: see notes.sql (run it after this file).
