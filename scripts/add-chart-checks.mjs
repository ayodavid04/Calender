// Three weekday gold chart check-ins, from Mon 2 Nov 2026 (David: "check my charts at certain times
// of the day and make calls", practising for a funded account).
//   London open   08:55, 35 min: takes over "Break + read the gold plan" (same slot, the 07:15 note is read in it)
//   US data + NY  13:30, 15 min: the 13:30 US data, NY opens 14:30. MXOPEN moves to 13:45 for 45 min
//   London close  15:30, 15 min: takes over the 15:30 "Break + read the gold note" (its 13:10 note is read at 13:30)
// 07:00 and 16:00 were the first picks; 07:00 is inside sleep and 16:00 is the tradesmen dials, so neither moved.
//   node scripts/add-chart-checks.mjs --print   what changes, as JSON
//   node scripts/add-chart-checks.mjs --apply   backs up the live data to backups/, then changes it
// Skips if the London open check is already there.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const now = new Date().toISOString();
const FIRST = "2026-11-02";
const HORIZON_DAYS = 14;
const WEEKDAYS = [1, 2, 3, 4, 5];
const READ_PLAN = "7bb32670-79a8-49b1-9fd2-6dd2de6bf3ef"; // Break + read the gold plan, 08:55
const READ_NOTE_1530 = "b59c0905-0e21-4bbf-9337-287a7cd70202"; // Break + read the gold note, 15:30
const CALLS = "Phone: http://100.66.113.73:5195/calls";

const check = (title, ideal, duration, notes, checklist) => ({
  id: crypto.randomUUID(),
  title,
  listId: null,
  duration,
  freq: { type: "days", days: WEEKDAYS },
  window: { start: ideal, end: addMinutes(ideal, duration) },
  ideal,
  priority: 3,
  active: true,
  createdAt: now,
  locked: true,
  checklist,
  notes: `${notes}\n${CALLS}`,
  reminders: [10, 1],
  holdsTasks: false,
});

function addMinutes(hm, mins) {
  const [h, m] = hm.split(":").map(Number);
  const t = h * 60 + m + mins;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

const days = Array.from({ length: HORIZON_DAYS }, (_, i) => {
  const d = new Date(`${FIRST}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d;
}).filter((d) => WEEKDAYS.includes(d.getUTCDay())).map((d) => d.toISOString().slice(0, 10));

// Same shape and id as the app's own routine copies (routines.ts makeCopy), so it never adds them twice.
const copy = (r, day) => ({
  id: `r:${r.id}:${day}`,
  title: r.title,
  listId: r.listId,
  tags: [],
  notes: r.notes,
  priority: r.priority,
  day,
  time: r.ideal,
  duration: r.duration,
  deadline: null,
  kind: "fixed",
  status: "todo",
  createdAt: now,
  closedAt: null,
  updatedAt: now,
  issue: null,
  routineId: r.id,
  occurrence: day,
  reminders: r.reminders,
  checklist: r.checklist.map((text, i) => ({ id: `${i}`, text, done: false })),
});

export function changes(data) {
  const trading = data.lists.find((l) => l.name.toLowerCase() === "trading")?.id ?? null;
  const routines = [
    check("Chart check: London open", "08:55", 35,
      "London opens 08:00. Read Claude's 07:15 note, then your own read. The rest of the slot is a break.",
      ["Read the 07:15 gold note (5 min)", "Asia high/low, PDH/PDL, week open: where is price?", "Call or no call, with the why. Log it on /calls"]),
    check("Chart check: US data + NY open", "13:30", 15,
      "US data lands 13:30, New York opens 14:30 (UK times from 2 Nov). The busiest 4 hours of the day start here.",
      ["Read the 13:10 gold note", "Red news at 13:30? No entry in the 2 minutes either side", "Call or no call, with the why. Log it on /calls"]),
    check("Chart check: London close", "15:30", 15,
      "London closes 16:00 into the NY afternoon. Moves are smaller from here, so size the target to what is left.",
      ["London high/low and the NY open range: where is price?", "Target inside the usual 4h move (about 13 points from here)", "Call or no call, with the why. Log it on /calls"]),
  ].map((r) => ({ ...r, listId: trading }));

  const mxopen = data.routines.find((r) => r.title === "MXOPEN");
  return { routines, mxopen, trading };
}

const mode = process.argv[2];
if (mode !== "--print" && mode !== "--apply") {
  console.error("usage: node scripts/add-chart-checks.mjs --print | --apply");
  process.exit(1);
}
const env = Object.fromEntries(
  readFileSync(join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
if (rows.length !== 1) throw new Error(`expected one planner account, found ${rows.length}`);
const { user_id, data } = rows[0];

if (data.routines.some((r) => r.title === "Chart check: London open")) {
  console.log("chart checks are already in, nothing changed");
  process.exit(0);
}
const { routines, mxopen } = changes(data);
const copies = routines.flatMap((r) => days.map((d) => copy(r, d)));
const paused = new Set([READ_PLAN, READ_NOTE_1530]);
const gone = data.tasks.filter((t) => paused.has(t.routineId) && t.status === "todo" && t.day >= FIRST).map((t) => t.id);
const moved = mxopen ? data.tasks.filter((t) => t.routineId === mxopen.id && t.status === "todo" && t.day >= FIRST && t.time === "13:30") : [];

if (mode === "--print") {
  console.log(JSON.stringify({ routines, copies: copies.length, removedCopies: gone.length, mxopenMoved: moved.map((t) => t.day) }, null, 1));
  process.exit(0);
}

mkdirSync(join(root, "backups"), { recursive: true });
const backup = join(root, "backups", `planner-backup-${now.replace(/[:.]/g, "-")}.json`);
writeFileSync(backup, JSON.stringify(data));

const goneSet = new Set(gone);
const movedSet = new Set(moved.map((t) => t.id));
const next = {
  ...data,
  routines: [
    ...data.routines.map((r) =>
      paused.has(r.id) ? { ...r, active: false }
        : mxopen && r.id === mxopen.id ? { ...r, ideal: "13:45", duration: 45 }
        : r),
    ...routines,
  ],
  tasks: [
    ...data.tasks.filter((t) => !goneSet.has(t.id))
      .map((t) => (movedSet.has(t.id) ? { ...t, time: "13:45", duration: 45, updatedAt: now } : t)),
    ...copies,
  ],
  // Stamped so a phone or laptop holding the old copy can't sync the old routines or slots back (merge.ts).
  deleted: { ...(data.deleted ?? {}), ...Object.fromEntries(gone.map((id) => [id, now])) },
  metaUpdatedAt: now,
};
const { error: e2 } = await db.from("app_state").update({ data: next, updated_at: now }).eq("user_id", user_id);
if (e2) throw e2;
console.log(`added 3 chart checks (${copies.length} slots ${days[0]} to ${days.at(-1)}), paused 2 gold-note breaks (${gone.length} slots removed), MXOPEN moved to 13:45 on ${moved.length} days; backup ${backup}`);
