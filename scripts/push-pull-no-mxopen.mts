// One-off, 14 Nov 2026: removes MXOPEN from the planner and turns the 75 Hard gym days into push/pull.
//   npx -y tsx C:/dev/planner/scripts/push-pull-no-mxopen.mts            (dry run)
//   npx -y tsx C:/dev/planner/scripts/push-pull-no-mxopen.mts --apply    (backs up, then saves)
// Push Mon + Thu, pull Tue + Fri: each muscle twice a week, 72 hours apart midweek.
// Legs ride on the split (squats Mon, RDLs Tue) so football Thu and boxing Wed stay fresh.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AppState } from "../src/lib/types";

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

// 1. MXOPEN out: its list, its routines and every task in it.
const mx = data.lists.find((l) => l.name === "MXOPEN");
let gone = 0;
if (mx) {
  data.deleted = data.deleted ?? {};
  for (const t of data.tasks.filter((t) => t.listId === mx.id)) data.deleted[t.id] = now;
  gone = data.tasks.filter((t) => t.listId === mx.id).length;
  data.tasks = data.tasks.filter((t) => t.listId !== mx.id);
  data.routines = (data.routines ?? []).filter((r) => r.listId !== mx.id);
  data.lists = data.lists.filter((l) => l.id !== mx.id);
}

// 2. Gym days to push/pull.
const push = [
  "Incline dumbbell press or bench, 3 to 4 sets",
  "Overhead press, 3 sets",
  "Dips or cable fly, 3 sets",
  "Lateral raises, 3 sets",
  "Triceps, 3 sets",
];
const pull = [
  "Pull-ups or lat pulldown, 3 to 4 sets",
  "Rows (cable, dumbbell or machine), 3 sets",
  "Face pulls or rear delts, 3 sets",
  "Biceps, 3 sets",
];
const plan: Record<string, { title: string; checklist: string[]; notes: string }> = {
  "Gym: push": {
    title: "Gym: push",
    checklist: [...push, "Squats or leg press, 2 to 3 sets, leave 2 reps in the tank"],
    notes: "Push 1 of 2 this week (next: Thu). 45 minutes minimum. Workout 1. Squats stay light so boxing Wed and football Thu feel fresh.",
  },
  "Gym: legs": {
    title: "Gym: pull",
    checklist: [...pull, "Romanian deadlifts, 2 to 3 sets, leave 2 reps in the tank"],
    notes: "Pull 1 of 2 this week (next: Fri). Workout 2, after padel. RDLs stay light so football Thu feels fresh.",
  },
  "Gym: pull": {
    title: "Gym: push",
    checklist: push,
    notes: "Push 2 of 2 (72 hours after Monday). Workout 2, after football, so no legs today.",
  },
  "Gym: upper": {
    title: "Gym: pull",
    checklist: pull,
    notes: "Pull 2 of 2 (72 hours after Tuesday). 45 minutes minimum. Workout 1.",
  },
  "Gym: full body or weak spots": {
    title: "Gym: arms, core + weak spots",
    checklist: ["Biceps and triceps, 3 sets each", "Core: planks, hanging leg raises, 3 sets each", "One weak spot from the week, 3 sets"],
    notes: "Light day. 45 minutes minimum. Workout 1. Push and pull start again Monday.",
  },
};
const changed: string[] = [];
for (const r of data.routines ?? []) {
  const p = r.active ? plan[r.title] : undefined;
  if (!p) continue;
  const oldTitle = r.title;
  Object.assign(r, { title: p.title, checklist: p.checklist, notes: p.notes });
  // Routine copies keep their id, so update the upcoming ones in place (newer updatedAt wins on sync).
  for (const t of data.tasks) {
    if (t.routineId !== r.id || t.status !== "todo" || (t.day ?? "") < "2026-11-14") continue;
    t.title = p.title;
    t.notes = p.notes;
    t.checklist = p.checklist.map((text, i) => ({ id: `${i}`, text, done: false }));
    t.updatedAt = now;
  }
  changed.push(`${oldTitle} -> ${p.title}`);
}
data.metaUpdatedAt = now;

console.log(`MXOPEN: list ${mx ? "removed" : "not found"}, tasks removed ${gone}`);
console.log(changed.join("\n"));
for (const day of ["2026-11-16", "2026-11-17", "2026-11-19", "2026-11-20", "2026-11-21"]) {
  const g = data.tasks.filter((t) => t.day === day && /^Gym/.test(t.title));
  console.log(day, g.map((t) => `${t.time} ${t.title} [${t.checklist?.length} steps]`).join(", "));
}

if (apply) {
  writeFileSync(`${root}/backups/2026-11-14-before-push-pull.json`, original);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("saved. backup: backups/2026-11-14-before-push-pull.json");
}
