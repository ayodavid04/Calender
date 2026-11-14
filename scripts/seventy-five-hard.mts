// One-off: rebuilds David's routines around 75 Hard (Day 1 Mon 16 Nov 2026).
//   npx -y tsx C:/dev/planner/scripts/seventy-five-hard.mts            (dry run, prints the week)
//   npx -y tsx C:/dev/planner/scripts/seventy-five-hard.mts --apply    (backs up, then saves)
// Old routines are switched off, not deleted, so any of them can be switched back on in the app.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { routineCopiesToAdd, staleRoutineCopies } from "../src/lib/routines";
import type { AppState, Routine, Task } from "../src/lib/types";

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
const data = rows[0].data as AppState;
const nowIso = new Date().toISOString();

const LIST = {
  travinyx: "30613a6e-3763-44eb-9ce3-7805ff0344f9",
  personal: "baab5acd-c535-4ae1-b579-69b26859cf3d",
  trading: "0de6aa72-f185-4f15-8461-c1de9a473122",
  career: "7d582143-c06b-4212-b10a-b7b3c418cc45",
};
let hard = data.lists.find((l) => l.name === "75 Hard");
if (!hard) {
  hard = { id: randomUUID(), name: "75 Hard", color: "#d9480f", folderId: null, order: -1 };
  data.lists.push(hard);
}
const H = hard.id;

const RULES =
  "75 Hard rules (miss one and tomorrow is Day 1): two 45 min workouts, one outside; 3 planned meals, no takeaway; 4 litres of water; 10 pages of a non-fiction book; progress photo; 10k steps.\n" +
  "Tracked but not restart rules: weed, porn, screen time.";

type Opts = Partial<Pick<Routine, "locked" | "checklist" | "notes" | "reminders" | "priority" | "window">>;
const made: Routine[] = [];
function R(title: string, listId: string, days: number[], ideal: string, duration: number, o: Opts = {}) {
  made.push({
    id: randomUUID(),
    title,
    listId,
    duration,
    freq: days.length === 7 ? { type: "daily" } : { type: "days", days },
    window: o.window ?? (o.locked ? { start: ideal, end: addMin(ideal, duration) } : { start: "07:00", end: "22:00" }),
    ideal,
    priority: o.priority ?? 2,
    active: true,
    createdAt: nowIso,
    locked: o.locked ?? false,
    checklist: o.checklist ?? [],
    notes: o.notes ?? "",
    reminders: o.reminders ?? [5],
    holdsTasks: false,
  });
}
function addMin(t: string, m: number) {
  const [h, mm] = t.split(":").map(Number);
  const x = h * 60 + mm + m;
  return x >= 1440 ? "24:00" : `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
}

// 0 = Sun ... 6 = Sat
const MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5, SAT = 6, SUN = 0;
const ALL = [0, 1, 2, 3, 4, 5, 6];
const meal = { locked: true, reminders: [0], priority: 1 as const };

// Checks
const morning = ["Progress photo", "Water: bottle 1 of 4", "Teeth brushed", "Top 3 for today written in the notes"];
R("Morning check", H, [MON, TUE, WED, THU, FRI], "08:00", 10, { checklist: morning, reminders: [0], priority: 3, notes: RULES, window: { start: "07:00", end: "11:00" } });
R("Morning check", H, [SAT, SUN], "09:00", 10, { checklist: morning, reminders: [0], priority: 3, notes: RULES, window: { start: "07:00", end: "11:00" } });
R("Night check", H, ALL, "22:30", 15, {
  priority: 3,
  reminders: [0],
  window: { start: "22:00", end: "23:45" },
  notes: RULES,
  checklist: [
    "Workout 1 done",
    "Outside workout done (45 min)",
    "10k steps",
    "4 litres of water",
    "3 meals, no takeaway",
    "Read 10 pages",
    "Showered",
    "Teeth brushed",
    "Did my top 3 (anything left is moved to a time)",
    "Screen time under today's limit",
    "No porn",
    "Weed: none, or less than yesterday",
  ],
});
R("Phone out of the bedroom, bed by 23:30", H, ALL, "23:00", 10, { locked: true, reminders: [0], priority: 3 });

// Food at set times
R("Breakfast", H, [MON, TUE, THU, FRI, SAT, SUN], "09:30", 30, meal);
R("Breakfast", H, [WED], "08:30", 30, meal);
R("Lunch", H, [MON, WED, FRI, SAT, SUN], "13:00", 30, meal);
R("Lunch", H, [TUE, THU], "11:45", 30, meal);
R("Dinner", H, ALL, "19:00", 45, meal);
R("Reading: 10 pages", H, ALL, "20:00", 30, { reminders: [0], priority: 3, window: { start: "19:45", end: "22:30" } });

// Workouts
const gym = { notes: "45 minutes minimum. Workout 1.", reminders: [10], priority: 3 as const, window: { start: "06:30", end: "21:30" } };
R("Gym: push", H, [MON], "08:15", 75, gym);
R("Gym: legs", H, [TUE], "17:30", 75, gym);
R("Gym: pull", H, [THU], "17:30", 75, gym);
R("Gym: upper", H, [FRI], "08:15", 75, gym);
R("Gym: full body or weak spots", H, [SAT], "10:00", 75, gym);
R("Padel (leave 12:40, outside)", H, [TUE], "12:40", 100, { locked: true, reminders: [15], priority: 3, notes: "13:00 to 14:00. Counts as your outside workout." });
R("Boxing (leave 09:50)", H, [WED], "09:50", 80, { locked: true, reminders: [15], priority: 3, notes: "10:00 to 11:00. Workout 1." });
R("Football (walk, leave 12:40, outside)", H, [THU], "12:40", 100, { locked: true, reminders: [15], priority: 3, notes: "13:00 to 14:00. Counts as your outside workout, and the walk adds steps." });
R("Outside: zone 2 skipping + walk", H, [MON, WED, FRI, SAT], "16:30", 60, {
  reminders: [10],
  priority: 3,
  window: { start: "07:00", end: "21:00" },
  checklist: ["10 min brisk walk", "Skip in 5 to 10 min blocks, easy pace, could still talk", "Walk to cool down"],
  notes: "Outside workout, 45 min minimum. Skipping time: week 1 about 20 to 25 min, week 2 about 30, week 3 on 35 to 40 if shins feel fine.",
});
R("Stretch / mobility (45 min)", H, [SUN], "10:00", 45, { reminders: [10], priority: 3, notes: "Workout 1." });
R("Long walk outside (60 min)", H, [SUN], "11:00", 60, { reminders: [10], priority: 3, notes: "Outside workout. Rest day for the shins." });

// Work
const jobs = {
  checklist: ["Open Claude's job list in the notes", "Apply to 3, top pick first, with the CV it names", "Tick them off in the Job tracker"],
  priority: 3 as const,
};
R("Job applications", LIST.career, [MON, FRI], "10:00", 60, jobs);
R("Job applications", LIST.career, [TUE, THU], "08:30", 60, jobs);
R("Job applications", LIST.career, [WED], "11:30", 60, jobs);
R("Job applications", LIST.career, [SUN], "16:30", 60, jobs);
const nestor = { notes: "Whatever Nestor is waiting on first.", priority: 3 as const };
R("Nestor / Kash", LIST.travinyx, [MON, FRI], "11:00", 90, nestor);
R("Nestor / Kash", LIST.travinyx, [TUE, THU], "10:00", 90, nestor);
R("Nestor / Kash", LIST.travinyx, [WED], "13:45", 90, nestor);
const trav = {
  checklist: [
    "Post one: Kash work or Travinyx (Claude's batch is in here Mon, Wed, Sat)",
    "5 contacts: a call, a DM or a walk-in",
    "Reply to enquiries and follow-ups due",
    "Build for the rest",
  ],
  notes: "Referrals first: this week ask Nestor for 2 or 3 names in the motor trade.",
  priority: 2 as const,
};
R("Travinyx: post, 5 contacts, build", LIST.travinyx, [MON, FRI], "13:45", 90, trav);
R("Travinyx: post, 5 contacts, build", LIST.travinyx, [TUE, THU], "14:45", 90, trav);
R("Travinyx: post, 5 contacts, build", LIST.travinyx, [WED], "17:30", 90, trav);
R("Travinyx: post, 5 contacts, build", LIST.travinyx, [SAT], "11:30", 90, trav);
const trade = { checklist: ["Read Claude's gold notes in here", "45 minutes, then close the charts"], priority: 1 as const };
R("Trading: gold notes, then 45 min", LIST.trading, [MON, WED, FRI], "15:30", 45, trade);
R("Trading: gold notes, then 45 min", LIST.trading, [TUE, THU], "16:30", 45, trade);
R("Trading: weekly review", LIST.trading, [SAT], "14:00", 30, { priority: 1, notes: "Claude's weekly review lands in here." });
R("Trading: weekly prep", LIST.trading, [SUN], "12:15", 30, { priority: 1, notes: "Claude's weekly prep lands in here." });

// Sunday reset
R("Sunday reset", H, [SUN], "13:45", 150, {
  priority: 3,
  checklist: [
    "Put a wash on, and dry it",
    "Food shop (Aldi or Lidl)",
    "Batch cook for the week",
    "Tidy your room",
    "Bedding (every 2 weeks)",
    "Week review: what got done, what slipped",
    "Plan next week: fixed things in, top 3 for Monday",
  ],
});

// One-offs
const task = (t: Partial<Task> & Pick<Task, "title" | "day" | "time" | "duration">): Task => ({
  id: randomUUID(), notes: "", listId: H, tags: [], priority: 3, deadline: null, kind: "flexible", status: "todo",
  createdAt: nowIso, closedAt: null, updatedAt: nowIso, checklist: [], ...t,
});
const oneOffs: Task[] = [
  task({
    title: "75 Hard prep (Day 1 is tomorrow)", day: "2026-11-15", time: "17:45", duration: 60,
    checklist: [
      "Screen Time: social apps limited to 30 min a day",
      "Downtime 23:00 to 07:30",
      "Limit Adult Websites switched on",
      "Someone you trust sets the Screen Time passcode",
      "Delete TikTok",
      "Pick your book",
      "A 1 litre bottle for water",
      "Day 0 photo",
    ].map((text, i) => ({ id: `${i}`, text, done: false })),
  }),
  task({ title: "75 Hard: Day 75, finished", day: "2027-01-29", time: "20:00", duration: 15, kind: "fixed", countdown: true }),
  task({ title: "75 Hard: week 1 review with Claude (what's too much)", day: "2026-11-22", time: "21:00", duration: 20 }),
];

// Switch off every old routine, add the new ones, clear their future copies and lay out the next two weeks.
const before = (data.routines ?? []).filter((r) => r.active).length;
for (const r of data.routines ?? []) r.active = false;
data.routines = [...(data.routines ?? []), ...made];
data.settings = { ...data.settings, followUps: 1, followUpEvery: 30 };
data.metaUpdatedAt = nowIso;
const stale = new Set(staleRoutineCopies(data, new Date()));
data.tasks = data.tasks.filter((t) => !stale.has(t.id));
data.tasks.push(...oneOffs);
const added = routineCopiesToAdd(data, new Date());
data.tasks.push(...added.map((t) => ({ ...t, updatedAt: nowIso })));

console.log(`old routines switched off: ${before}; new routines: ${made.length}; old copies cleared: ${stale.size}; new copies: ${added.length}`);
for (const day of ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-22"]) {
  console.log(`\n${day}`);
  data.tasks.filter((t) => t.day === day && t.status === "todo").sort((a, b) => (a.time! < b.time! ? -1 : 1))
    .forEach((t) => console.log(`  ${t.time} ${String(t.duration).padStart(3)}m  ${t.title}${t.issue ? `  !! ${t.issue}` : ""}`));
}

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  // `data` was changed in place above, so read the untouched copy again for the backup.
  const { data: fresh } = await db.from("app_state").select("data").eq("user_id", user_id);
  writeFileSync(`${root}/backups/2026-11-14-before-75-hard.json`, JSON.stringify(fresh![0].data));
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("\nsaved. backup: backups/2026-11-14-before-75-hard.json");
}
