-- 19 Dec 2026, v11: the small notes Claude and Codex share, one row per file, for the Claude + Codex page.
-- The laptop sends them after each save (scripts/shared-notes.mjs). Creating a table touches no existing rows. Run:
--   npx wrangler d1 execute planner --remote --file migrations/0003-shared-notes.sql
create table if not exists shared_notes (
  user_id text not null,
  name text not null,      -- "trading.md", or "daily/2026-12-18-codex.md"
  body text not null,
  updated_at text not null,
  primary key (user_id, name)
);
