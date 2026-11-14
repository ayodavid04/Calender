// One-off, 14 Nov 2026: the 75 Hard gym sessions become a continuous A/B/C/D rotation.
//   npx -y tsx C:/dev/planner/scripts/gym-abcd.mts            (dry run, prints gaps per muscle)
//   npx -y tsx C:/dev/planner/scripts/gym-abcd.mts --apply    (backs up, then saves)
// A push, B pull, C chest + back, D arms + shoulders, carried across weeks (Monday doesn't reset it).
// Small top-up sets keep every muscle in at least every other session, so on Mon, Tue, Thu, Fri, Sat
// no muscle waits more than 3 days: C adds side delts + triceps, D adds light rows.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseYmd } from "../src/lib/dates";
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

type W = { title: string; focus: string; steps: string[]; muscles: string[]; legs: string };
const WORKOUTS: W[] = [
  {
    title: "Gym A: push",
    focus: "Chest, front and side delts, triceps.",
    steps: ["Incline dumbbell press, 3 to 4 sets of 6 to 8", "Overhead press, 3 sets of 6 to 8", "Dips or cable fly, 3 sets of 10 to 12", "Lateral raises, 3 sets of 12 to 15", "Triceps pushdown, 3 sets of 10 to 12"],
    muscles: ["chest", "shoulders", "triceps"],
    legs: "Squats or leg press, 2 to 3 sets, leave 2 reps in the tank",
  },
  {
    title: "Gym B: pull",
    focus: "Lats, upper back, rear delts, biceps.",
    steps: ["Pull-ups or lat pulldown, 3 to 4 sets of 6 to 8", "Barbell or dumbbell row, 3 sets of 6 to 8", "Face pulls, 3 sets of 12 to 15", "Barbell or EZ curl, 3 sets of 8 to 10"],
    muscles: ["back", "biceps", "rear delts"],
    legs: "Romanian deadlifts, 2 to 3 sets, leave 2 reps in the tank",
  },
  {
    title: "Gym C: chest + back",
    focus: "Extra chest and back with different exercises from A and B.",
    steps: ["Flat bench or machine press, 3 sets of 6 to 8 (heavy)", "Chest-supported row, 3 sets of 6 to 8 (heavy)", "Cable fly, 2 sets of 12 to 15", "Close or neutral grip pulldown, 2 sets of 10 to 12", "Top-up: lateral raises + triceps, 2 sets each (keeps shoulders and triceps inside 3 days)"],
    muscles: ["chest", "back", "shoulders", "triceps"],
    legs: "Squats or leg press, 2 to 3 sets, leave 2 reps in the tank",
  },
  {
    title: "Gym D: arms + shoulders",
    focus: "Biceps, triceps, side and rear delts.",
    steps: ["Seated dumbbell shoulder press, 3 sets of 8 to 10", "Lateral raises, 3 sets of 12 to 15", "Rear delt fly, 2 sets of 12 to 15", "Incline or hammer curls, 3 sets of 10 to 12", "Overhead triceps extension, 3 sets of 10 to 12", "Top-up: cable row, 2 light sets (keeps back inside 3 days)"],
    muscles: ["shoulders", "rear delts", "biceps", "triceps", "back"],
    legs: "Romanian deadlifts, 2 to 3 sets, leave 2 reps in the tank",
  },
];
const LOG = "Log weight x reps next to each exercise in the notes. First two exercises heavy, the rest for the pump. Beat last time by a rep or a bit of weight.";

const sessions = data.tasks
  .filter((t) => t.status === "todo" && /^Gym(: push|: pull| [A-D]:)/.test(t.title) && !t.routineId && (t.day ?? "") >= "2026-11-16")
  .sort((a, b) => (a.day! < b.day! ? -1 : 1));

sessions.forEach((t, i) => {
  const w = WORKOUTS[i % 4];
  const next = WORKOUTS[(i + 1) % 4];
  const dow = parseYmd(t.day!).getDay();
  const legs = dow === 1 || dow === 6; // Mon and Sat only: padel Tue, boxing Wed, football Thu
  const slot = dow === 2 ? "Workout 2, after padel." : dow === 4 ? "Workout 2, after football, so no legs today." : "Workout 1.";
  t.title = w.title;
  t.notes = `${w.focus} 45 minutes minimum. ${slot}\nNext gym day: ${next.title}. If you miss one, do the next one in the order; don't skip ahead.\n${LOG}`;
  t.checklist = [...w.steps, ...(legs ? [w.legs] : [])].map((text, k) => ({ id: `${k}`, text, done: false }));
  t.updatedAt = now;
});

console.log(`sessions updated: ${sessions.length}`);
for (const t of sessions.slice(0, 10)) console.log(`  ${t.day} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][parseYmd(t.day!).getDay()]} ${t.time} ${t.title}`);
const all = ["chest", "back", "shoulders", "triceps", "biceps", "rear delts"];
for (const m of all) {
  const days = sessions.filter((_, i) => WORKOUTS[i % 4].muscles.includes(m)).map((t) => parseYmd(t.day!).getTime());
  const gaps = days.slice(1).map((d, i) => Math.round((d - days[i]) / 864e5));
  console.log(`${m.padEnd(10)} sessions ${days.length}, longest gap ${Math.max(...gaps)} days`);
}

if (apply) {
  writeFileSync(`${root}/backups/2026-11-14-before-gym-abcd.json`, original);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("saved. backup: backups/2026-11-14-before-gym-abcd.json");
}
