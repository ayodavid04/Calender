// One-off, 14 Nov 2026: puts the Travinyx income and content plan into the 75 Hard week.
// (Plan: C:\dev\prospects\ops\plans\2026-11-14-income-and-content-plan.docx)
//   npx -y tsx C:/dev/planner/scripts/income-plan.mts            (dry run)
//   npx -y tsx C:/dev/planner/scripts/income-plan.mts --apply    (backs up, then saves)
// No new daily blocks: the weekly targets go into the blocks that already exist.
//   Job applications: 3 jobs a day (18 a week) + 2 freelance/contract on weekdays (10).
//   Travinyx: 2 agency partners + 2 direct prospects + 2 follow-ups on weekdays (10 each a week),
//             core post Mon (Kash proof), Wed (owner problem/fix), Fri (demo).
//   Sunday reset: the week's numbers. Plus a one-off setup session on Sun 15 Nov.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { parseYmd } from "../src/lib/dates";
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
const original = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
const now = new Date().toISOString();
const H = data.lists.find((l) => l.name === "75 Hard")!.id;

const POSITION = 'Travinyx: "Software that runs behind your business." Bring me the problem, I figure out the fix. Not just websites. Use real proof (Kash booking + deposits), never invented results.';
const days = (r: Routine) => (r.freq.type === "days" ? r.freq.days : r.freq.type === "daily" ? [0, 1, 2, 3, 4, 5, 6] : []);

type Plan = { title?: string; checklist: string[]; notes: string; duration?: number };
function planFor(r: Routine): Plan | null {
  const d = days(r);
  if (r.title === "Job applications") {
    const weekday = !d.includes(0);
    return {
      checklist: [
        "3 quality job applications from Claude's list, CV it names",
        ...(weekday ? ["2 freelance / contract applications or proposals"] : []),
        "Check each vacancy is live on the original site first",
        "Log them in the tracker",
      ],
      notes: "Week targets: 15 to 20 jobs, 10 freelance/contract. Quality over volume: no generic applications just to hit the number. Be accurate about experience.",
    };
  }
  if (r.title.startsWith("Travinyx")) {
    const post = d.includes(1) || d.includes(3) || d.includes(5);
    const sat = d.includes(6);
    if (sat)
      return {
        title: "Travinyx: replies, follow-ups, next week's posts",
        checklist: ["Reply to enquiries and DMs", "Follow-ups due", "Plan next week's 3 core posts (Mon proof, Wed insight, Fri demo)", "Gather the screen recordings for them"],
        notes: POSITION,
      };
    return {
      title: "Travinyx: post, 6 contacts, build",
      checklist: [
        ...(post ? ["Post today's core idea, edited per platform: LinkedIn, TikTok, Instagram first (Mon: Kash proof, Wed: owner problem and fix, Fri: demo)"] : ["Prep the next core post: screen recording, AI voiceover, subtitles"]),
        "2 agency partner contacts (tailored overflow / white-label message)",
        "2 direct prospects, only where there's a specific problem to name",
        "2 follow-ups",
        "Reply to enquiries",
        "Build or edit for the rest",
      ],
      notes: `${POSITION}\nWeek targets: 10 agency contacts, 10 direct prospects, 10 follow-ups, 3 core posts.${d.includes(1) ? "\nMonday: read the agency and freelance research lists that land at 9am." : ""}`,
    };
  }
  if (r.title === "Sunday reset") {
    return {
      checklist: [
        "Put a wash on, and dry it",
        "Food shop (Aldi or Lidl)",
        "Batch cook for the week",
        "Tidy your room",
        "Bedding (every 2 weeks)",
        "Week numbers: applications sent, replies, calls and interviews, proposals, offers, revenue",
        "Content numbers: views, saves, profile visits, clicks, enquiries (not just views)",
        "Keep what got replies, change what didn't",
        "Plan next week: fixed things in, top 3 for Monday",
      ],
      notes: "Protect time for paid work (Nestor) and applications. Social media supports the income plan, it isn't the plan.",
    };
  }
  return null;
}

// Copies of switched-off routines that a device with an old cached copy synced back in: remove them and
// record them in `deleted` so the next merge drops them instead of bringing them back again.
const live = new Set((data.routines ?? []).filter((r) => r.active).map((r) => r.id));
const ghosts = data.tasks.filter((t) => t.routineId && !live.has(t.routineId) && t.status === "todo" && (t.day ?? "") >= "2026-11-14");
data.deleted = data.deleted ?? {};
for (const t of ghosts) data.deleted[t.id] = now;
data.tasks = data.tasks.filter((t) => !ghosts.includes(t));
console.log(`old switched-off blocks removed and marked deleted: ${ghosts.length}`);

const changed: string[] = [];
for (const r of (data.routines ?? []).filter((x) => x.active)) {
  const p = planFor(r);
  if (!p) continue;
  if (p.title) r.title = p.title;
  r.checklist = p.checklist;
  r.notes = p.notes;
  // Copies keep their id; update the upcoming ones in place (newer updatedAt wins on sync).
  for (const t of data.tasks) {
    if (t.routineId !== r.id || t.status !== "todo" || (t.day ?? "") < "2026-11-15") continue;
    t.title = r.title;
    t.notes = p.notes + (t.notes?.includes("=== ") ? "\n\n" + t.notes.slice(t.notes.indexOf("=== ")) : "");
    t.checklist = p.checklist.map((text, i) => ({ id: `${i}`, text, done: false }));
    t.updatedAt = now;
  }
  changed.push(`${r.title} [${days(r).join(",")}]`);
}

const setup: Task = {
  id: randomUUID(), title: "Income plan setup session (90 min, don't polish)", notes: "From the income and content plan. Don't spend it polishing graphics.",
  listId: data.lists.find((l) => l.name === "Travinyx")!.id, tags: [], priority: 3,
  day: "2026-11-15", time: "20:30", duration: 90, deadline: null, kind: "flexible", status: "todo",
  createdAt: now, closedAt: null, updatedAt: now, reminders: [10],
  checklist: [
    "Finish profiles on the top freelance / contract and recruitment platforms",
    "LinkedIn headline + About: software delivery, CRM and business systems, data and reporting, automation",
    "One shared tracker: jobs, freelance leads, agencies, direct prospects, content, follow-ups",
    "Kash Motors screenshots and demo clips, customer and payment details blurred",
    "Write week 1's three core post ideas (Mon proof, Wed insight, Fri demo)",
  ].map((text, i) => ({ id: `${i}`, text, done: false })),
};
if (!data.tasks.some((t) => t.title === setup.title)) data.tasks.push(setup);
data.metaUpdatedAt = now;

console.log(changed.join("\n"));
for (const day of ["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-21"]) {
  console.log(`\n${day} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][parseYmd(day).getDay()]}`);
  for (const t of data.tasks.filter((t) => t.day === day && t.status === "todo" && /Travinyx|Job app|Sunday reset|Income plan/.test(t.title)).sort((a, b) => (a.time! < b.time! ? -1 : 1)))
    console.log(`  ${t.time} ${t.title}\n    - ${t.checklist?.map((c) => c.text.slice(0, 60)).join("\n    - ")}`);
}

if (apply) {
  writeFileSync(`${root}/backups/2026-11-14-before-income-plan.json`, original);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("\nsaved. backup: backups/2026-11-14-before-income-plan.json");
}
