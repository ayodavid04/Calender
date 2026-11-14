// One-off, 14 Nov 2026: push/pull that keeps rolling across weeks instead of resetting every Monday.
//   npx -y tsx C:/dev/planner/scripts/push-pull-rotation.mts            (dry run)
//   npx -y tsx C:/dev/planner/scripts/push-pull-rotation.mts --apply    (backs up, then saves)
// Gym days Mon, Tue, Thu, Fri, Sat alternate push, pull, push, pull... from Mon 16 Nov to Fri 29 Jan,
// so the same session never waits more than 72 hours, weekends included.
// Weekly routines can't alternate, so the gym sessions become one-off tasks and the gym routines switch off.
// Also: appointments buzz through the day before (2 hours apart) and again on the day.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { addDays, parseYmd } from "../src/lib/dates";
import { staleRoutineCopies } from "../src/lib/routines";
import type { AppState, Task } from "../src/lib/types";

const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const apply = process.argv.includes("--apply");
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id } = rows[0];
const original = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
const now = new Date().toISOString();
const H = data.lists.find((l) => l.name === "75 Hard")!.id;

// Switch off the weekly gym routines and clear their upcoming copies.
let off = 0;
for (const r of data.routines ?? []) if (r.active && r.title.startsWith("Gym:")) { r.active = false; off++; }
const stale = new Set(staleRoutineCopies(data, new Date()));
data.tasks = data.tasks.filter((t) => !stale.has(t.id));

const PUSH = ["Incline dumbbell press or bench, 3 to 4 sets", "Overhead press, 3 sets", "Dips or cable fly, 3 sets", "Lateral raises, 3 sets", "Triceps, 3 sets"];
const PULL = ["Pull-ups or lat pulldown, 3 to 4 sets", "Rows (cable, dumbbell or machine), 3 sets", "Face pulls or rear delts, 3 sets", "Biceps, 3 sets"];
// Mon 08:15, Tue 17:30 (after padel), Thu 17:30 (after football), Fri 08:15, Sat 10:00
const SLOT: Record<number, { time: string; legs: boolean; note: string }> = {
  1: { time: "08:15", legs: true, note: "Workout 1." },
  2: { time: "17:30", legs: false, note: "Workout 2, after padel. No legs: football is Thursday." },
  4: { time: "17:30", legs: false, note: "Workout 2, after football, so no legs today." },
  5: { time: "08:15", legs: false, note: "Workout 1." },
  6: { time: "10:00", legs: true, note: "Workout 1." },
};

const made: Task[] = [];
let n = 0;
for (let day = "2026-11-16"; day <= "2027-01-29"; day = addDays(day, 1)) {
  const slot = SLOT[parseYmd(day).getDay()];
  if (!slot) continue;
  const push = n % 2 === 0;
  n++;
  const next = push ? "pull" : "push";
  const steps = [...(push ? PUSH : PULL)];
  if (slot.legs) steps.push(push ? "Squats or leg press, 2 to 3 sets, leave 2 reps in the tank" : "Romanian deadlifts, 2 to 3 sets, leave 2 reps in the tank");
  made.push({
    id: randomUUID(),
    title: push ? "Gym: push" : "Gym: pull",
    notes: `${push ? "Chest, shoulders, triceps" : "Back, biceps, rear delts"}. 45 minutes minimum. ${slot.note} Next gym day is ${next}.`,
    listId: H, tags: [], priority: 3,
    day, time: slot.time, duration: 75, deadline: null,
    kind: "flexible", status: "todo", createdAt: now, closedAt: null, updatedAt: now,
    reminders: [10],
    checklist: steps.map((text, i) => ({ id: `${i}`, text, done: false })),
  });
}
data.tasks.push(...made);

// Appointments (fixed tasks that aren't routine blocks): every 2 hours through the day before, then on the day.
data.settings = { ...data.settings, eventReminders: [1560, 1440, 1320, 1200, 180, 60, 20, 5] };
data.metaUpdatedAt = now;

console.log(`gym routines off: ${off}; old copies cleared: ${stale.size}; gym sessions added: ${made.length}`);
for (const t of made.slice(0, 12)) console.log(`  ${t.day} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][parseYmd(t.day!).getDay()]} ${t.time} ${t.title} (${t.checklist!.length} steps)`);
// Longest gap between two sessions of the same kind, in days.
for (const kind of ["Gym: push", "Gym: pull"]) {
  const days = made.filter((t) => t.title === kind).map((t) => parseYmd(t.day!).getTime());
  console.log(kind, "longest gap (days):", Math.max(...days.slice(1).map((d, i) => (d - days[i]) / 864e5)));
}

if (apply) {
  writeFileSync(`${root}/backups/2026-11-14-before-rotation.json`, original);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("saved. backup: backups/2026-11-14-before-rotation.json");
}
