# Planner: build plan

A personal to-do list and calendar for one user (David), used every day on iPhone and desktop.
It works like TickTick, plus one smart part: if something clashes or gets missed, the app moves
flexible tasks to the next good slot by itself (like SkedPal, Motion and Reclaim, without the
project management side).

Must cost £0 to run.

## Status

- **Step 1 done** (6 Oct 2026). Run it with `npm run dev`, tests with `npm test`.
  Data is saved in the browser only for now; phone/laptop sync arrives with Supabase in step 3.
- **Step 2 done** (6 Oct 2026). Logic in `src/lib/replan.ts` (tests in `replan.test.ts`), wired up in
  `src/lib/store.ts` (`placed`, `moveLater`). Normal working hours in Settings, custom hours per list.
  Moves show a message with Undo. Until step 3's prompt exists, "Didn't do it" is a button on missed
  tasks in the list and in the task editor.
- **Step 3 built** (6 Oct 2026), waiting on setup (see `SETUP.md`). Sync: `src/lib/sync.ts` + `merge.ts`
  (newest version of each task wins, deletes stick). Reminders: `src/server/reminders.ts` (what's due),
  `src/server/send.ts` (sends it), run every minute by `netlify/functions/send-reminders.mts`.
  Check-in screen: `src/components/CheckIn.tsx`. Without Supabase keys the app runs on one device as before.
  Reminder sending moved from the planned Supabase pg_cron to a Netlify scheduled function, so
  everything deploys in one place.
- **Redesign** (7 Oct 2026): TickTick/Reclaim-style UI per the travinyx-site taste rules. App opens on
  Today; Tasks tabs Today / Next 7 Days / Completed; calendar Day / Week / Month / Agenda.
- **Step 5 (routines) done** (7 Oct 2026), ahead of Outlook. `src/lib/routines.ts`: every day / certain
  days / X times a week, a time window and ideal time; copies go on the calendar 14 days ahead as
  flexible tasks (`routineId`, id `r:<routine>:<occurrence>` so devices agree), move only inside their
  window and day (or week for X-a-week), streaks. Also: Task / Event / Routine choice when adding,
  "Find a time for me" on tasks (replan trigger `place`), bulk select with Done / Delete.
- **Clients and projects** (30 Oct 2026), the start of David's own Travinyx CRM inside the planner: a third
  screen (Clients) beside Tasks and Calendar. Clients hold projects; a project has parts (what the client is
  getting), a board (To do / Doing / Done), a Parts view with progress per part, and "Done so far" (finished
  to-dos plus dated notes). Project to-dos are ordinary tasks with `projectId`, so they still show on Today and
  the calendar and can be auto-placed. Clients and projects sync item by item like tasks (`merge.ts`), so an
  older copy of the app can't wipe them. Logic in `src/lib/projects.ts`; Kash Motors added by
  `scripts/add-kash.mjs`. Next agreed steps: money per client, then a public book-a-call page, then sprint
  and phase views.
- **Messages (DM inbox v1)** (1 Nov 2026): Instagram and Facebook Messenger DMs to Travinyx land in a Messages
  screen and push to the phone. Meta posts to `src/app/api/meta/webhook/route.ts`; the signature check and
  parsing are in `src/server/meta/webhook.ts` (no dependencies, so it can move to the client office product's
  edge functions); `src/server/meta/store.ts` files messages once per Meta id and sends the push. Messages
  live in their own tables (`inbox_threads`, `inbox_messages`), never in `app_state`. Screen in
  `src/components/Messages.tsx`: Open in Instagram/Messenger to reply, Make client, Add follow-up (a normal
  task), Mark as lead, Archive. Setup steps in `SETUP.md` Part 3. Not in v1: replying from the planner
  (Send API, 24-hour window) and WhatsApp (Cloud API coexistence through a provider). Later: a front desk
  agent that drafts replies, draft mode first.

---

## 1. What the app does

### To-do list
- Quick add with words: `Call Kaycey tomorrow 3pm #calls !high ~Travinyx` fills in date, time,
  tag, priority and list. No AI needed (use `chrono-node` for dates).
- Each task has: title, notes, list, tags, priority (None / Low / Medium / High),
  due date, duration, and whether it's **fixed** or **flexible**.
- Statuses: To do, Done, **Won't Do** (closed without pretending it got done).
- **Subtasks:**
  - by default just a checklist of tick boxes
  - any subtask can also be given its own time on the calendar
  - the main task shows progress (3/5)
  - ticking the last subtask completes the main task

### Lists
- Lists like Travinyx, Personal, Trading, each with a **colour** shown on the calendar.
- **Folders** to group lists (e.g. Business > Travinyx, Shopify).
- **Working hours per list** (e.g. Trading 08:00 to 10:00, Calls 10:00 to 17:00). When the app
  moves a task, it only lands inside its list's hours.
- **Smart lists:** Today, Tomorrow, Next 7 Days, Overdue.
- **Saved filters:** save a combination like "High priority + #travinyx + this week".

### Calendar
- Day, week and month views. The day view is the main screen.
- Add events and drag them around. Drag a to-do from the list onto the calendar to give it a time.
- Every timed item is either:
  - **Fixed:** doctor, meetings. Never moved by the app.
  - **Flexible:** to-dos. The user places them, but the app may move them.

### Eisenhower Matrix
- Four boxes: Do now (urgent + important), Plan (important), Delegate/quick (urgent), Drop.
- **Auto-sorted:** important = High priority; urgent = due within 2 days (setting).
- **Drag between boxes** to override (changes priority / sets an urgent flag).
- **Filter by list** (just Travinyx, just Personal...).
- **Drag from the matrix straight onto the calendar.**

### Recurring tasks
- Daily, weekly, monthly, plus flexible rules: every 3 days, weekdays only, etc.
- **Repeat from completion:** next one is set from when it was done ("clean room every 7 days").
- **Skip once** without breaking the repeat.
- **Times per week:** "Gym 3x a week, 60 min" and the app finds the slots itself, inside the
  list's working hours.

### Pomodoro / focus timer
- Start the timer from a task. Time is logged against that task.
- Custom focus and break lengths.
- Focus stats: focus time per day, per list, per task.

### Countdowns
- A task's deadline can show as a countdown automatically.
- Count up too ("days since").
- Alerts as it gets close (e.g. 7 days, 1 day before; configurable).

---

## 2. The smart part: moving things automatically

The app moves a **flexible** task in two cases:

1. **Clash.** A fixed event is added or moved on top of it.
   Example: Cold calls 14:00 to 16:00 (flexible). Doctor added at 14:30 (fixed).
   Cold calls moves to the next free 2 hours.
2. **Missed.** The user answers **Not done** after the task's time passes.

How it picks the new slot:
1. Find the earliest free gap that fits the task's full duration, inside its list's working
   hours, before its due date, not overlapping anything else.
2. If there is no gap, it may push out a **lower priority** flexible task (which then gets moved
   the same way). It never pushes out a higher or equal priority task, and never moves a fixed one.
3. If it still doesn't fit, it doesn't force it. It flags the task as "Doesn't fit" and asks the
   user what to do (move the deadline, shorten it, or pick a time).
4. Every move is shown to the user in plain words:
   "Cold calls moved to 16:30 because of Doctor".

Keep this logic in one pure function so it can be tested with fake days:

```ts
replan(items, lists, settings, now, trigger) → { moves, unplaced }
```

No AI is used for any of this.

---

## 3. Reminders and "did you do it?"

- Default reminders on every timed item: **1 hour, 30 min, 15 min, 5 min before**.
  The defaults can be changed in settings and per task.
- When a flexible task's time ends, send: **"Did you do Cold calls?"**
  Tapping it opens a screen with **Done / Not done / Won't Do**.
  - Done: mark complete.
  - Not done: run the replan (section 2) and show where it moved.
  - Won't Do: close it.
- If the user doesn't answer, remind again after 15 min (setting), up to a limit.

iPhone notes:
- The app is a **PWA**. The user opens it in Safari, taps Share > Add to Home Screen, then allows
  notifications. Web push only works on iPhone after that step (iOS 16.4+).
- iPhone web notifications **cannot have buttons**, so the Done / Not done choice lives on the
  screen the notification opens.

---

## 4. Outlook

- Read the user's Outlook calendar so existing appointments appear as **fixed** events without
  retyping them, and so new Outlook appointments trigger the clash check.
- Use Microsoft Graph (free app registration in Azure, read-only calendar permission).
  Sync every few minutes.
- The app does not write to Outlook in the first version.

---

## 5. Tech (all free tiers)

| Part | Choice |
|---|---|
| App | Next.js, installable PWA, mobile-first |
| Hosting | Netlify |
| Database + login | Supabase (Postgres, single user, row level security on the user's id) |
| Reminder sending | Supabase `pg_cron` every minute calls an Edge Function that sends due notifications with `web-push` (VAPID keys) |
| Dates in quick add | `chrono-node` |
| Recurrence | `rrule` |
| Outlook | Microsoft Graph, read-only |

Timezone: Europe/London. Store times in UTC, show in local time.

---

## 6. Build order

Each phase should be usable before starting the next.

1. **Tasks, lists, calendar.** Quick add, lists with colours and folders, day/week/month views,
   drag to move, fixed vs flexible, notes, Won't Do, smart lists.
2. **The smart part.** Clash detection and replan, "Doesn't fit" handling, the "what moved" message.
   Unit tests for `replan` with fake days.
3. **Reminders and "did you do it?"** PWA install, push setup, 60/30/15/5 reminders, end-of-task
   prompt, follow-ups. Test on the real iPhone.
4. **Outlook.** Read appointments in as fixed events.
5. **Recurring tasks**, including times per week and skip once.
6. **Eisenhower Matrix.**
7. **Subtasks.**
8. **Pomodoro and focus stats.**
9. **Countdowns.**
10. **Tags and saved filters.**

---

## 7. Not in scope (for now)

- Sections, dependencies, time budgets, AI. (Client projects arrived 30 Oct, see Status.)
- Home screen widgets (need a native app-store build).
- Other users, sharing, billing.
