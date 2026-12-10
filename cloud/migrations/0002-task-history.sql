-- 11 Dec 2026, v10: each task's History (who changed what, and why auto-move moved it).
-- Its own table so a task row stays small: the app sends new lines in small batches and fetches
-- one task's lines only when that task is opened. Nothing reads the whole table.
-- Creating a table touches no existing rows. Run:
--   npx wrangler d1 execute planner --remote --file migrations/0002-task-history.sql
create table if not exists history (
  id text primary key,
  user_id text not null,
  task_id text not null,
  at text not null,
  who text not null,       -- You, Auto-move, Planner (the app tidying up), Claude
  text text not null,
  tag text                 -- 'added' for the line made when the task was created
);
create index if not exists history_task on history (user_id, task_id, at);
