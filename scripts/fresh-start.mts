// One-off (15 Nov 2026): a fresh planner for 75 Hard Day 1.
//   npx -y tsx C:/dev/planner/scripts/fresh-start.mts            (dry run)
//   npx -y tsx C:/dev/planner/scripts/fresh-start.mts --apply    (backs up, then saves)
// 1. Deletes every unticked task from before today, plus today's that have already finished
//    (recorded in data.deleted so an old cache on another device can't sync them back).
// 2. Skipping goes on the days with no padel, boxing or football: Mon, Fri, Sat, Sun.
//    Wednesday (boxing is indoors) gets a 45 min brisk walk as the outside workout instead.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { routineCopiesToAdd } from "../src/lib/routines";
import type { AppState, Task } from "../src/lib/types";

// Same day only is fine here: nothing today runs past midnight except bed, which is left alone if still on.
function endOf(t: Task) {
  const [h, m] = t.time!.split(":").map(Number);
  const total = Math.min(h * 60 + m + t.duration, 1439);
  return { day: t.day!, time: `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}` };
}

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
const now = new Date();
const nowIso = now.toISOString();
const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
const today = `${p.year}-${p.month}-${p.day}`;
const nowKey = `${today} ${p.hour}:${p.minute}`;

data.deleted = data.deleted ?? {};
const drop = new Set<string>();
const kill = (id: string) => { drop.add(id); data.deleted![id] = nowIso; };

// 1. Old unticked tasks.
for (const t of data.tasks) {
  if (t.status !== "todo" || !t.day) continue;
  if (t.day < today) kill(t.id);
  else if (t.day === today && t.time) {
    const e = endOf(t);
    if (`${e.day} ${e.time}` <= nowKey) kill(t.id);
  }
}
const oldCount = drop.size;

// 2. Skipping on non-sport days.
const skip = data.routines!.find((r) => r.active && r.title === "Outside: zone 2 skipping + walk")!;
const walk = data.routines!.find((r) => r.active && r.title === "Long walk outside (60 min)")!;
if (!skip || !walk) throw new Error("skipping or long walk routine not found");
skip.freq = { type: "days", days: [1, 5, 6] }; // Mon, Fri, Sat at 16:30
// Sunday's long walk becomes Sunday's skipping, same 11:00 slot.
Object.assign(walk, {
  title: skip.title,
  duration: skip.duration,
  checklist: skip.checklist,
  notes: skip.notes,
});
data.routines!.push({
  ...skip,
  id: randomUUID(),
  title: "Outside: 45 min brisk walk",
  freq: { type: "days", days: [3] },
  createdAt: nowIso,
  checklist: ["45 minutes, brisk, outside", "Counts as your outside workout (boxing is inside)"],
  notes: "Wednesday's outside workout. No skipping today, boxing is your workout 1.",
});
// Clear the future copies of the two changed routines so they're laid out again with the new days and titles.
for (const t of data.tasks) {
  if (t.status === "todo" && (t.routineId === skip.id || t.routineId === walk.id) && (t.day ?? "") >= today) kill(t.id);
}

data.tasks = data.tasks.filter((t) => !drop.has(t.id));
const added = routineCopiesToAdd(data, now).map((t) => ({ ...t, updatedAt: nowIso }));
data.tasks.push(...added);
data.metaUpdatedAt = nowIso;

console.log(`today ${today}, now ${nowKey}`);
console.log(`old unticked tasks removed: ${oldCount}; routine copies redone: ${drop.size - oldCount} out, ${added.length} in`);
console.log("\nleft today:");
data.tasks.filter((t) => t.day === today && t.status === "todo").forEach((t) => console.log(`  ${t.time} ${t.title}`));
for (const day of ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]) {
  const sporty = data.tasks.filter((t) => t.day === day && t.status === "todo" && /skipping|walk|padel|boxing|football|gym|stretch/i.test(t.title));
  console.log(`${day}: ${sporty.map((t) => `${t.time} ${t.title}`).join(" | ")}`);
}
const stillOld = data.tasks.filter((t) => t.status === "todo" && t.day && t.day < today).length;
console.log(`\nunticked tasks before today now: ${stillOld}`);

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/2026-11-15-before-fresh-start.json`, original);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("saved. backup: backups/2026-11-15-before-fresh-start.json");
}
