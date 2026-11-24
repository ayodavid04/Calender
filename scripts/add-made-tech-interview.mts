// One-off: Made Tech Data Analyst interview, Tue 1 Dec 2026 14:00 (moved from 24 Nov) (Google Meet), plus prep blocks.
//   npx -y tsx C:/dev/planner/scripts/add-made-tech-interview.mts           (dry run)
//   npx -y tsx C:/dev/planner/scripts/add-made-tech-interview.mts --apply   (backs up, then saves)
// Skips if the interview is already in.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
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
const data = rows[0].data as AppState;
const nowIso = new Date().toISOString();
const CAREER = "7d582143-c06b-4212-b10a-b7b3c418cc45";
const TITLE = "INTERVIEW: Made Tech Data Analyst (Google Meet)";

if (data.tasks.some((t) => t.title === TITLE && t.status === "todo")) {
  console.log("already in, nothing to do");
  process.exit(0);
}

const PREP = "Prep pack: C:\\dev\\job-search\\interviews\\2026-11-24-made-tech-prep.md";
const steps = (xs: string[]) => xs.map((text, i) => ({ id: `${i}`, text, done: false }));
const task = (t: Partial<Task> & Pick<Task, "title" | "day" | "time" | "duration">): Task => ({
  id: randomUUID(), notes: "", listId: CAREER, tags: ["interview"], priority: 3, deadline: null, kind: "fixed", status: "todo",
  createdAt: nowIso, closedAt: null, updatedAt: nowIso, checklist: [], ...t,
});

const add: Task[] = [
  task({
    title: TITLE, day: "2026-12-01", time: "14:00", duration: 60, countdown: true,
    notes:
      "Panel: Beth Williams (Senior Data Scientist) and Rob Young (Senior Data Analyst). Competency based, 1 hour.\n" +
      "Link is in Dillon's email (Searchability). No travel, join from home by 13:50.\n" +
      "Dillon calls you on the morning, and again after for feedback.\n" + PREP,
    checklist: steps([
      "Google Meet link tested, camera and mic work",
      "Prep pack open on a second screen",
      "Power BI dashboard or dbt project ready to share if asked",
      "3 questions for them written down",
      "Water, quiet room, phone on silent",
    ]),
  }),
  task({
    title: "Made Tech: SC clearance answer to Dillon", day: "2026-11-25", time: "10:00", duration: 15,
    notes: "The ad says SC must be held and live. Tell Dillon straight where you stand before Tue 1 Dec. See section 1 of the prep pack.\n" + PREP,
  }),
  task({
    title: "Made Tech prep: STAR stories out loud", day: "2026-11-30", time: "17:00", duration: 90,
    notes: PREP,
    checklist: steps([
      "Read section 3 (the six themes) and say each story out loud once",
      "Stats refresher: section 4",
      "Read the GOV.UK Service Standard page and Made Tech's about page",
      "Pick the dashboard to show",
    ]),
  }),
];

data.tasks.push(...add);
data.metaUpdatedAt = nowIso;
for (const t of add) console.log(`${t.day} ${t.time} ${t.duration}m  ${t.title}`);

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  const { data: fresh } = await db.from("app_state").select("data").eq("user_id", user_id);
  writeFileSync(`${root}/backups/2026-11-24-before-made-tech.json`, JSON.stringify(fresh![0].data));
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("\nsaved. backup: backups/2026-11-24-before-made-tech.json");
} else console.log("\ndry run, add --apply to save");
