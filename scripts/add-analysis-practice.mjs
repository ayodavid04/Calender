// 4 Dec 2026: Made Tech feedback said David's analysis "wasn't strong enough". Eight one-off analysis sessions
// (Career list) from tonight to Sat 12 Dec, in free gaps, each leading into the Merseyside cards that build it.
// One-offs on their days, not routines (feedback-planner-edits-that-day-only). Skips any title already in.
//   node scripts/add-analysis-practice.mjs            dry run
//   node scripts/add-analysis-practice.mjs --apply    saves
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const svc = async (path, body) => {
  const r = await fetch(`${env.PLANNER_API_URL}/svc/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-svc-secret": env.PLANNER_SVC_SECRET }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const apply = process.argv.includes("--apply");
const CAREER = "7d582143-c06b-4212-b10a-b7b3c418cc45";
const REPO = "C:\\dev\\PROJECTS\\Merseyside-Crime-Intelligence-Analytics-";

const FRAME =
  "The analysis answer, every time (this is what 'strong analysis' means to a panel):\n" +
  "1. The question, and who it's for\n" +
  "2. The data, and how you checked it\n" +
  "3. The method, and why that one\n" +
  "4. The result as a number (how big, not just 'higher')\n" +
  "5. The limits (what it can't tell you)\n" +
  "6. So what: what you'd recommend\n" +
  "Every session ends with saying one finding through all six, out loud, 2 minutes max.";
const WHY = "Why: Made Tech said your analysis wasn't strong enough (feedback 4 Dec). The Python analysis cards (MS 6.1 to 6.4) aren't done yet, so you had no analysis of your own to talk through from question to recommendation. This fixes that.";

const S = [
  { day: "2026-12-04", time: "20:45", duration: 45, title: "Analysis 1: what they meant, and the six-step answer",
    done: "You can say the six steps from memory and put one Merseyside question through them.",
    steps: [
      "Write their feedback in your own words as a note in the Career space: what they said and how it felt",
      "Read the six steps below twice, then close them and write them from memory",
      "Lesson 0001 types of analysis (phone course, or learning/lessons/0001-types-of-analysis.html)",
      "Label Q1 to Q10 in analysis/QUESTIONS.md: descriptive, diagnostic, predictive or prescriptive",
      "Out loud: Q2 (crime by deprivation decile) through the six steps, using the numbers you already have (decile 1 154.5 vs decile 10 27.4 per 1,000 a year)",
    ] },
  { day: "2026-12-05", time: "14:45", duration: 60, title: "Analysis 2: MS 6.1 Explore before you test",
    done: "MS 6.1's Done when is true, and you can answer 'how do you familiarise yourself with a dataset?' from your own notebook.",
    steps: [
      "Open card MS 6.1 on the Merseyside board and do its steps in analysis/analysis.ipynb. You write every line",
      "Shape, one row = ?, nulls, ranges, skew of the crime rate. Write each finding as one line",
      "Why is the rate skewed, and what does that mean for which test you can use next time?",
      "Out loud: 'how would you get to know a new dataset?' with your own numbers, six steps",
      "Session note in the planner",
    ] },
  { day: "2026-12-07", time: "17:30", duration: 60, title: "Analysis 3: MS E.2 Q1 concentration and Q2 deprivation (SQL)",
    done: "MS E.2's Done when is true: both queries run from their .sql files, totals check out, one-sentence answer plus caveat each.",
    steps: [
      "Do card MS E.2 on the board",
      "Before each query: the question in one sentence and what one row of the answer is",
      "After: sanity-check the total and write the caveat",
      "Out loud: Q1 through the six steps. 'So what' = where would the council put its money?",
    ] },
  { day: "2026-12-08", time: "20:45", duration: 60, title: "Analysis 4: MS 6.2 Hypothesis test",
    done: "MS 6.2's Done when is true, and you can say what the p-value means AND how big the difference is.",
    steps: [
      "Do card MS 6.2. H0 and H1 written before any code",
      "Pick the test from the shape you found in 6.1 and say why (Mann-Whitney, not a t-test, if it's skewed)",
      "Report the effect size (ratio of medians), not just the p-value",
      "Out loud: explain the result to a council manager with no stats words",
    ] },
  { day: "2026-12-09", time: "20:45", duration: 60, title: "Analysis 5: MS 6.3 Regression",
    done: "MS 6.3's Done when is true, and you can read one coefficient in plain English.",
    steps: [
      "Do card MS 6.3 (crime domain left out, and say why: it's built from crime)",
      "Read one coefficient out loud in plain English",
      "Which areas have big residuals? Those are the ones that buck the trend (Q7 should agree)",
      "Out loud: 'correlation isn't causation' with a real reason from this data (where police look, city centre visitors)",
    ] },
  { day: "2026-12-10", time: "20:45", duration: 60, title: "Analysis 6: How do you validate your data? (the answer you missed)",
    done: "You can say the validation process in one breath and point at a real check in the repo for each step.",
    steps: [
      "Write the process: define what valid looks like, profile, apply checks, reconcile to the source, investigate exceptions (don't auto-delete), record what changed",
      "Write one reconciliation query yourself: row counts raw > staging > fact_crime by month (303,687 at the start)",
      "Write one exception report: every row that breaks a rule, with the reason",
      "Out loud: the 8,804 'duplicates' that were real ASB reports, as your validation story",
    ] },
  { day: "2026-12-11", time: "17:30", duration: 60, title: "Analysis 7: Three findings a council manager could act on",
    done: "Three findings written, each with a number, a limit and a recommendation. This is the start of MS 9.1.",
    steps: [
      "Pick your three strongest results from sessions 2 to 6",
      "Each one: one sentence finding with the number, one sentence limit, one sentence recommendation",
      "Put them in the README draft (card MS 9.1)",
      "Out loud: all three in under 3 minutes, recorded on your phone. Listen back once",
    ] },
  { day: "2026-12-12", time: "14:45", duration: 60, title: "Analysis 8: Mock interview, analysis questions only",
    done: "Mock done with Claude, recorded, and a short list of gaps written in the Career space.",
    steps: [
      "Ask Claude for a mock: 'walk me through an analysis you did', 'how do you validate data', 'a client says your number is wrong', a live case ('crime went up 20% in Sefton, the council asks why')",
      "Answer every one from your own project with a number to point at",
      "Record and time each answer. 2 minutes max",
      "Write the gaps as a note in the Career space. They become next week's sessions",
    ] },
];

const parts = await svc("parts", { with_tasks: true });
const have = new Set(parts.tasks.filter((t) => t.status === "todo").map((t) => t.title));
const now = new Date().toISOString();
const changes = [];
for (const s of S) {
  if (have.has(s.title)) { console.log(`already in: ${s.title}`); continue; }
  const id = randomUUID();
  const data = {
    id, title: s.title, listId: CAREER, tags: ["analysis"], priority: 3, day: s.day, time: s.time, duration: s.duration,
    deadline: null, kind: "flexible", status: "todo", createdAt: now, closedAt: null, updatedAt: now, reminders: [5],
    notes: `Done when: ${s.done}\n\n${WHY}\n\n${FRAME}\n\nRepo: ${REPO}`,
    checklist: s.steps.map((text, i) => ({ id: String(i), text, done: false })),
  };
  changes.push({ kind: "task", id, stamp: now, data });
  console.log(`${s.day} ${s.time} ${s.duration}m  ${s.title}`);
}
if (apply && changes.length) {
  await svc("sync", { user_id: parts.user_id, since: Number.MAX_SAFE_INTEGER, changes });
  console.log(`\nsaved ${changes.length} session(s)`);
} else console.log(apply ? "\nnothing to add" : "\ndry run, add --apply to save");
