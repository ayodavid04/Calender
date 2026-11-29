-- The planner's data on Cloudflare D1 (replaces Supabase, Nov 2026).
-- The planner is stored one item per row, so a device only sends and fetches what changed.
-- Safe to run more than once.

create table if not exists users (
  id text primary key,
  email text not null unique,
  pw_hash text not null,           -- scrypt, made and checked on the Vercel side (Node), never here
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table if not exists sessions (
  token_hash text primary key,     -- sha-256 of the token; the token itself only lives on the device
  user_id text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Every change gets the next number for that user. A device remembers the last number it saw
-- and asks only for rows after it.
create table if not exists counters (
  user_id text primary key,
  seq integer not null default 0
);

-- kind: task | client | project | deleted | meta. For 'deleted', data is the time it was deleted.
-- For 'meta' (id 'meta'): lists, folders, routines and settings, which change together.
create table if not exists items (
  user_id text not null,
  kind text not null,
  id text not null,
  data text not null,
  stamp text not null,             -- updatedAt (or createdAt): the newest copy wins
  seq integer not null,
  primary key (user_id, kind, id)
);
create index if not exists items_seq on items (user_id, seq);

create table if not exists notes (
  id text primary key,
  user_id text not null,
  space_id text, section_id text, project_id text, part_id text, task_id text,
  author text not null default 'me',
  kind text not null default 'note',
  title text, body text not null default '', tidy text, feeling text, day text,
  images text not null default '[]',
  created_at text not null,
  updated_at text not null,
  deleted_at text
);
create index if not exists notes_pull on notes (user_id, updated_at);

create table if not exists files (
  path text primary key,           -- <user>/<note>/<n>.jpg
  user_id text not null,
  content_type text not null,
  body blob not null
);

create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id text not null,
  p256dh text not null,
  auth text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table if not exists sent_notifications (
  key text primary key,
  user_id text not null,
  sent_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table if not exists inbox_threads (
  id text primary key,
  user_id text not null,
  channel text not null,
  account_id text not null,
  external_user_id text not null,
  name text, username text,
  status text not null default 'new',
  client_id text,
  last_message_at text not null,
  last_direction text not null default 'in',
  last_text text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (user_id, channel, external_user_id)
);
create index if not exists inbox_threads_pull on inbox_threads (user_id, updated_at);

create table if not exists inbox_messages (
  id text primary key,
  thread_id text not null,
  user_id text not null,
  mid text not null,
  direction text not null,
  text text,
  attachments text not null default '[]',
  sent_at text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (user_id, mid)
);
create index if not exists inbox_messages_thread on inbox_messages (thread_id, created_at);

-- The every-minute jobs (reminders, widget) read only the rows they need, not every item:
-- D1's free plan counts rows read, so a full scan every minute would add up.
create index if not exists items_kind on items (kind, user_id);
create index if not exists items_task_day on items (user_id, kind, json_extract(data, '$.day'));
