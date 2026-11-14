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

// A and B are the heavy strength days (4x4 on the big lifts); C and D are lighter muscle-growth days.
type W = { title: string; focus: string; steps: string[]; muscles: string[]; legs: string; log: string };
const WARM = "Warm-up: 5 min skipping + arm circles and band pull-aparts";
const RAMP = "Ramp-up before the first lift (doesn't count): bar x 10, 50% x 5, 70% x 3, 85% x 1";
const HEAVY_LOG =
  "STRENGTH DAY. 4x4 at a weight you could do 5 or 6 times, rest 2 to 3 min. Got all 16 reps clean? Add 2.5 kg next time. " +
  "Second big lift: 2 ramp sets (60% x 3, 80% x 1), shoulders are already warm. Log weight x reps in the notes.";
const LIGHT_LOG =
  "MUSCLE GROWTH DAY. Lighter weight, 10 to 15 reps, slow on the way down, stop 1 or 2 reps short of failure, rest 60 to 90 s. " +
  "No ramp sets needed: make the first set of each exercise a bit lighter. Log weight x reps in the notes.";
const WORKOUTS: W[] = [
  {
    title: "Gym A: push (heavy)",
    focus: "Strength: chest, shoulders, triceps.",
    steps: [WARM, RAMP, "Bench press, 4x4 heavy", "Overhead press, 4x4 heavy", "Weighted dips, 3x5", "Close-grip bench or heavy pushdown, 3x6", "Lateral raises, 2x12 (light)"],
    muscles: ["chest", "shoulders", "triceps"],
    legs: "Squats or leg press, 2 to 3 sets, leave 2 reps in the tank",
    log: HEAVY_LOG,
  },
  {
    title: "Gym B: pull (heavy)",
    focus: "Strength: back, biceps, rear delts.",
    steps: [WARM, RAMP, "Weighted pull-ups or heavy pulldown, 4x4", "Barbell row, 4x4 heavy", "Heavy dumbbell row, 3x5 each arm", "Barbell curl, 3x6", "Face pulls, 2x15 (light, for the shoulders)"],
    muscles: ["back", "biceps", "rear delts"],
    legs: "Romanian deadlifts, 2 to 3 sets, leave 2 reps in the tank",
    log: HEAVY_LOG,
  },
  {
    title: "Gym C: chest + back (growth)",
    focus: "Muscle growth: chest and back, different exercises from A and B.",
    steps: [WARM, "Incline dumbbell press, 3x10 to 12", "Seated cable row, 3x10 to 12", "Pec fly or cable fly, 3x12 to 15", "Lat pulldown, 3x10 to 12", "Top-up: lateral raises + triceps, 2x12 to 15 each (keeps shoulders and triceps inside 3 days)"],
    muscles: ["chest", "back", "shoulders", "triceps"],
    legs: "Squats or leg press, 2 to 3 sets, leave 2 reps in the tank",
    log: LIGHT_LOG,
  },
  {
    title: "Gym D: arms + shoulders (growth)",
    focus: "Muscle growth: biceps, triceps, side and rear delts.",
    steps: [WARM, "Seated dumbbell shoulder press, 3x10 to 12", "Lateral raises, 3x12 to 15", "Rear delt fly, 3x15", "Incline or hammer curls, 3x10 to 12", "Overhead triceps extension, 3x10 to 12", "Top-up: cable row, 2x12 light (keeps back inside 3 days)"],
    muscles: ["shoulders", "rear delts", "biceps", "triceps", "back"],
    legs: "Romanian deadlifts, 2 to 3 sets, leave 2 reps in the tank",
    log: LIGHT_LOG,
  },
];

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
  t.notes = `${w.focus} 45 minutes minimum. ${slot}\nNext gym day: ${next.title}. If you miss one, do the next one in the order; don't skip ahead.\n${w.log}`;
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
