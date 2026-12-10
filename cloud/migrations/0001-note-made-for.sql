-- 10 Dec 2026, v9 part 3: what each note was for.
-- made_for: 'random', 'while' (written while doing a block) or 'after' (written after finishing one, in the
-- "Did you do it?" check). Null for Claude's and the agents' notes and for notes saved before this change.
-- block_id / block_title: the block, and its title when the note was saved (old blocks get cleared out).
-- Adding columns in SQLite rewrites nothing, so existing rows are untouched.
-- Back up first:  npx wrangler d1 export planner --remote --table notes --output ../backups/notes-before-made-for.sql
-- Then run:       npx wrangler d1 execute planner --remote --file migrations/0001-note-made-for.sql
alter table notes add column made_for text;
alter table notes add column block_id text;
alter table notes add column block_title text;
