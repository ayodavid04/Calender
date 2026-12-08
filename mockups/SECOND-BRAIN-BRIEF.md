# Second brain + Travinyx dashboard: brief for whoever edits the mockups

Written 8 Dec 2026. Mockups only. Nothing here is built into the live planner yet.

## What David asked for (his words, lightly cleaned)

- The planner is "a massive ERP, CRM, planning thing just for me", made of separate dashboards, not one page with everything crammed in.
- Pressing Travinyx opens its own dashboard. Travinyx is bigger than the other spaces. Trading gets its own one later.
- Inside Travinyx: the progress of each market from research onwards. Drill down from markets, to one market, to its stages, tiers and potential leads, to "ready to contact" once the TPS check is done. It should feel like subfolders of subfolders, but "it's not in folders".
- A second brain in the style of Obsidian and MindCorpus: nodes, links and tags. Small standalone things ("learn chess") are different from big projects (Merseyside, AdventureWorks, SQL), and everything connects to spaces like Personal.
- It should look like a neural network.
- He rejected the earlier one-page Sales pipeline (`planner-v6-travinyx-sales.html`, and the live Sales page built from it) as "clumpy" and "two dashboards in a dashboard".
- David's verdict on `planner-v7-brain.html` is that it's not good enough. That's why you're being asked to edit it.

## The references

- MindCorpus (mindcorpus.org) bills itself as "an Obsidian you never have to organise". Its look is a black screen with thousands of coloured particles, a few glowing hub cells, and thin wires between them.
- Obsidian's graph view shows dots for notes and lines for links, coloured by group, with a force layout.

## The two files

Both are single self-contained HTML files: one canvas, plain JavaScript, no build step, and Google Fonts (Geist) as the only external load. To preview one, open it in a browser.

### planner-v7-brain.html (the second brain)

- A force-directed graph on a full-screen canvas. Dust particles cluster around nodes and are coloured by area.
- Areas and their colours: Travinyx `#6ea8ff`, Career `#5cc08d`, Personal `#f472b6`, Trading `#e5a93b`, 75 Hard `#f06b6b`.
- Node kinds, following PARA (Projects, Areas, Resources, Archives):
  - area
  - project
  - resource (hollow ring)
  - client
  - market
  - lesson
  - tag (diamond)
  - note
- Filters sit top left. The panel on the right explains the selected node and lists its wires.
- Typing "learn chess" and pressing Add creates a Chess resource under Personal › Skills, with 3 lessons.
- The node names are real planner things, such as Kash Motors, Merseyside, AdventureWorks, SQL speedrun and Gold. The ~120 small note dots are made up.

### planner-v7-travinyx.html (the Travinyx dashboard)

- A breadcrumb trail runs across the top, for example: `Travinyx › Markets › H2 Job software › Ready to call › firm`. The network sits on the left and the same level appears as a plain list on the right.
- The levels:
  - **Root**: Markets, Clients, Content, Websites.
  - **Markets**: 23 industries in rings, by how far each got (at calls, dropped at shortlist, parked, dropped after calls, not looked at yet).
  - **One market**: a chain of 9 stages: Research → Screened → Shortlisted → Leads found → Checked → Ready to call → Contacted → Talking → Client. Its firms are dots around the furthest stage they reached.
  - **One firm**: phone, opener, and the call buttons (mock).
- The market and firm data is real, as of 8 Dec 2026.
- `window.__go(path)` jumps to a level, for testing.

## How the real planner stores things (for when this gets built)

See `2-planner-code.md` for the code.

- **Spaces** are the planner's lists: Travinyx, Personal, Trading, Career, Follow-ups, 75 Hard. They live in the meta item's `data.lists`, each with its sections.
- **Projects and tasks** are items synced through `cloud/src/index.ts`. Tasks carry `tags`, `listId` and `projectId`.
- **Notes** have their own table (`cloud/schema.sql`), with these fields:
  - `space_id`, `section_id`, `project_id`, `part_id`, `task_id`
  - `kind`, `title`, `body`, `tidy`, `feeling`, `day`, `images`

  The front end is `src/lib/notes.ts`, `src/lib/notesCore.ts` and `src/components/Notes.tsx`.
- **Travinyx leads** come from a CSV on David's laptop. `scripts/sales.mts` pushes them to the `sales_leads` table, and the current Sales page is `src/components/Sales.tsx` with `src/lib/salesCore.ts`.
- **The front end** is Next.js, deployed on Vercel. That Next.js version has breaking changes, so read `AGENTS.md` before writing any Next code.

## Rules for any copy on screen

- No em dashes.
- Plain words. Nothing that sounds AI-written.
- The home screen shows what's next, not stat tiles or KPIs.
