-- The Jobs page: jobs, recruitment agencies and one "board" row (the search rules and how they changed).
-- The laptop's Job tracker.xlsx sends data; taps in the app change status, on_date and interview and wait here
-- (exported = 0) until the laptop has written them into the tracker. Safe to run more than once.
create table if not exists jobs (
  user_id text not null,
  kind text not null,               -- job | agency | board
  id text not null,                 -- a job's link, or "manual:<company>:<title>" when it has none; an agency's name
  data text not null,
  status text not null default '',  -- a job's Status in the tracker; an agency: '' | registered | swap
  on_date text,                     -- applied on / registered on
  interview text,                   -- the interview's date, or 'yes' when the date isn't known
  gone integer not null default 0,  -- 1 = taken out of the tracker (kept, so every device hears about it)
  exported integer not null default 1,
  changed_at text,                  -- when it was last changed in the app
  updated_at text not null,
  primary key (user_id, kind, id)
);
create index if not exists jobs_pull on jobs (user_id, updated_at);
create index if not exists jobs_out on jobs (user_id, exported);
