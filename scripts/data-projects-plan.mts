// Task boards for the two data portfolio projects (kanban, milestones, parts in order, slices inside).
// v2, 24 Nov 2026: replaces the project's to-dos with the revised plan (design stage, end-to-end slices,
// David builds the warehouse himself, evidence in every "done means"). Old to-dos are deleted with a sync
// tombstone; items marked done here are added as done. Also writes PROJECT_PLAN.md into each project folder.
//   npx -y tsx C:/dev/planner/scripts/data-projects-plan.mts           (dry run)
//   npx -y tsx C:/dev/planner/scripts/data-projects-plan.mts --apply   (backs up, then saves)
// Skips a project whose notes already carry this version's tag.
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
const TODAY = "2026-11-24";
const TAG = "[plan v2]";

type Item = { t: string; mins: number; who?: "claude"; today?: boolean; done?: boolean; notes?: string; steps?: string[] };
type Part = { m: number; title: string; done: string; items: Item[] };
type Plan = { match: RegExp; short: string; folder: string; notes: string; milestones: string[]; parts: Part[] };

const METHOD =
  "How it's run: agile, as a kanban board. The design is settled first (part 1), then the build goes in small slices: " +
  "one entity end to end (pull, land, check, re-run), then the next, so problems show up early. One card in Doing at a time. " +
  "Every part ends with a 'done means' check, and that check includes the evidence (doc, test result, screenshot). " +
  "The hours are a first guess, not a promise: aim to be able to explain every piece, not to finish fast.";

const AW: Plan = {
  match: /^AdventureWorks/,
  short: "AW",
  folder: "C:/dev/adventureworks-erp",
  milestones: ["Understand the source", "Data in", "Warehouse", "Delivery"],
  notes:
    "Practice project, do this one FIRST. The ERP (screens, API, exports, webhooks, order simulator on http://localhost:4690) is the " +
    "company system you've been given access to. Claude built it; it is not your work. Everything from part 1 on is yours: " +
    "the design, your own warehouse database, the extractor, the webhook receiver, dbt, the star schema, the analysis.\n" +
    "Code: C:/dev/adventureworks-erp. ERP scope: docs/ERP_APP_SCOPE.md. Plan: PROJECT_PLAN.md.\n" + METHOD,
  parts: [
    { m: 0, title: "0. Set up", done: "the read-only login works in DBeaver and the repo is on GitHub", items: [
      { t: "Run db/readonly_login.sql as postgres", mins: 10, done: true },
      { t: "Make the adventureworks-erp GitHub repo, send Claude the link", mins: 10, today: true },
    ] },
    { m: 0, title: "1. Design", done: "docs/DESIGN.md has the questions, a diagram and a decisions log", items: [
      { t: "Write the 5 business questions the warehouse must answer", mins: 30,
        notes: "e.g. sales by territory and month, online vs store, top products by margin, repeat customers, customers who moved." },
      { t: "Draw the architecture: ERP > API + webhooks > aw_warehouse raw > dbt > marts", mins: 30 },
      { t: "Start the decisions log (why a separate warehouse DB, why ELT, watermark + after_id, keys)", mins: 30 },
    ] },
    { m: 0, title: "2. Explore the ERP", done: "docs/source_dictionary.md lists every table you'll pull, its grain and its keys", items: [
      { t: "Click through the 5 ERP screens, download one CSV and one JSON", mins: 30 },
      { t: "DBeaver as aw_readonly: map the sales tables", mins: 45,
        steps: ["salesorderheader to salesorderdetail (one to many)", "customer, person, address", "product, productinventory", "the grain of each table in one line"] },
      { t: "Call the API by hand with the key, note paging and modified_since", mins: 20 },
      { t: "Write docs/source_dictionary.md", mins: 45 },
    ] },
    { m: 1, title: "3. Build your warehouse", done: "aw_warehouse exists, your loader login can write raw, nothing can write to the ERP", items: [
      { t: "Write db/warehouse_setup.sql yourself: database aw_warehouse, login aw_loader, schema raw", mins: 45,
        notes: "Run it as postgres in DBeaver (Alt+X). The password goes in .env, never in git." },
      { t: "Create raw._extract_state (endpoint, watermark, last_id, last_run, rows)", mins: 20 },
    ] },
    { m: 1, title: "4. Extract in slices", done: "for each slice the raw count matches the ERP and a re-run pulls only the changes", items: [
      { t: "Slice 1, customers end to end: raw table, extractor, count check, incremental re-run", mins: 120 },
      { t: "Slice 2: products and inventory", mins: 60 },
      { t: "Slice 3: orders with their lines (nested JSON into raw.sales_orders + raw.order_lines)", mins: 90 },
      { t: "Simulator on for 5 min, re-run, counts still match the ERP", mins: 30 },
      { t: "Data quality report per run: rows, nulls, duplicates", mins: 45 },
    ] },
    { m: 1, title: "5. Webhook receiver", done: "a test event lands, a bad signature is refused, the same event twice lands once", items: [
      { t: "FastAPI receiver: check the HMAC signature, land into raw.webhook_events", mins: 90 },
      { t: "Failure cases: bad signature, duplicate event, receiver down and the ERP retries", mins: 60 },
      { t: "Register it on the Integrations page, send a test event, read the delivery log", mins: 20 },
    ] },
    { m: 2, title: "6. dbt staging", done: "dbt build passes and dbt docs is generated (your data dictionary)", items: [
      { t: "Set up dbt, sources.yml on the raw tables", mins: 45 },
      { t: "Staging models: latest version of each row (row_number on modifieddate)", mins: 90 },
      { t: "Tests and column descriptions, then dbt docs generate", mins: 60 },
    ] },
    { m: 2, title: "7. Star schema and reconciliation", done: "fact_sales totals match the ERP to the penny, as a dbt test", items: [
      { t: "fact_sales at order-line grain + dim_customer, dim_product, dim_date, dim_territory", mins: 120 },
      { t: "Reconciliation test: fact totals vs ERP / API totals", mins: 45 },
      { t: "Write up the double counting trap (header freight repeated on every line)", mins: 30 },
    ] },
    { m: 2, title: "8. Snapshot", done: "a customer who moved shows both addresses with valid_from / valid_to", items: [
      { t: "dbt snapshot on customer address, let the simulator move people, show the history", mins: 60 },
    ] },
    { m: 3, title: "9. Analysis", done: "the 5 design questions answered in SQL from the marts, one chart each", items: [
      { t: "Answer the 5 business questions from the marts", mins: 120 },
    ] },
    { m: 3, title: "10. Write-up", done: "a README a hiring manager reads in 2 minutes, pushed and pinned", items: [
      { t: "README: diagram, what's sample / simulated / yours, test + reconciliation results, screenshots", mins: 90 },
      { t: "Push to GitHub, pin the repo on your profile", mins: 10 },
    ] },
  ],
};

const MS: Plan = {
  match: /^Merseyside/,
  short: "MS",
  folder: "C:/dev/public-sector-data-platform",
  milestones: ["Understand the source", "Data in", "Warehouse", "Delivery"],
  notes:
    "The big portfolio project, do it SECOND (after AdventureWorks). Real police.uk, deprivation and population data for Merseyside's 923 neighbourhoods.\n" +
    "Already done: file loader, raw > staging > marts, 46 dbt tests passing, 45-query SQL workbook. The two simulated systems (police_rms, ref_hub) " +
    "are the source you're given (Claude built them, not your work). Yours: the API over them, the extract, dbt on it, analysis, Power BI, findings.\n" +
    "Code: C:/dev/public-sector-data-platform. Plan: PROJECT_PLAN.md. API brief: docs/SOURCE_SYSTEMS.md.\n" + METHOD,
  parts: [
    { m: 0, title: "0. Set up the source systems", done: "police_rms and ref_hub exist and police_rms.py check runs", items: [
      { t: "Run db/create_source_systems.sql as postgres (DBeaver, Alt+X)", mins: 10, today: true,
        notes: "C:\\dev\\public-sector-data-platform\\db\\create_source_systems.sql on your postgres connection. Then tell Claude 'done'." },
      { t: "Claude builds police_rms + ref_hub from the real data", mins: 15, who: "claude",
        notes: "ref_hub.py build, police_rms.py reset, advance --to 2026-06, check. Leaves 3 months to practise incremental pulls." },
    ] },
    { m: 0, title: "1. Design", done: "docs/DESIGN_EXTRACT.md: what your API serves, a diagram, a decisions log", items: [
      { t: "Decisions log: ELT, keyset paging, a watermark per endpoint, report_id as the key", mins: 45 },
      { t: "Update the architecture diagram: two systems > your API > raw > dbt > marts", mins: 30 },
    ] },
    { m: 0, title: "2. Explore the systems", done: "a source data dictionary for rms and ref", items: [
      { t: "DBeaver as extract_reader: look at every rms and ref table", mins: 45 },
      { t: "Query each trap in docs/SOURCE_SYSTEMS.md", mins: 45,
        steps: ["ASB reports with no crime_ref", "many rows on one updated_at", "stop_search has no LSOA", "2024 vs 2026 council codes"] },
      { t: "Write the source data dictionary", mins: 45 },
    ] },
    { m: 1, title: "3. Slice 1: lookups end to end", done: "categories, outcome types and locations land in raw and the counts match", items: [
      { t: "FastAPI app as extract_reader with the 3 lookup endpoints", mins: 60 },
      { t: "Extractor lands them in raw.rms_* with audit columns, counts checked", mins: 60 },
    ] },
    { m: 1, title: "4. Slice 2: crime reports, incremental", done: "after one advance your pull matches rms.change_log", items: [
      { t: "crime-reports endpoint with updated_since + after_id", mins: 60 },
      { t: "Extractor + raw._extract_state watermark", mins: 90 },
      { t: "Advance one month, pull again, check against rms.change_log", mins: 30 },
    ] },
    { m: 1, title: "5. Slice 3: outcome events and stop searches", done: "both land and re-runs pull only what's new", items: [
      { t: "outcome-events (append-only, created_since) + stop-searches end to end", mins: 90 },
    ] },
    { m: 1, title: "6. Slice 4: reference hub", done: "lsoas, deprivation and population land in raw.ref_*", items: [
      { t: "ref endpoints (lsoas, deprivation, population) end to end", mins: 90 },
    ] },
    { m: 2, title: "7. dbt on the new sources", done: "marts build from your extract, all tests pass, totals match the file route", items: [
      { t: "Sources + staging with latest-row dedupe", mins: 90 },
      { t: "Pivot the long ref tables back to one row per LSOA", mins: 60 },
      { t: "Test: every location LSOA exists in ref (no foreign key across systems)", mins: 30 },
      { t: "Reconcile: new route vs the file-loaded marts, same totals", mins: 45 },
    ] },
    { m: 3, title: "8. Analysis", done: "three methods run, results written in plain English", items: [
      { t: "Hypothesis test: crime rate in most vs least deprived deciles", mins: 90 },
      { t: "Regression: crime rate on deprivation domains", mins: 90 },
      { t: "Clustering: types of neighbourhood", mins: 90 },
    ] },
    { m: 3, title: "9. Power BI", done: "one report page a council manager understands without you", items: [
      { t: "Connect Power BI to the marts, build the KPIs and the map", mins: 120 },
      { t: "Screenshots into docs, .pbix kept local (git-ignored)", mins: 20 },
    ] },
    { m: 3, title: "10. Write-up", done: "README findings, limits and how to run, pushed and pinned", items: [
      { t: "5 findings + recommendations in the README", mins: 60 },
      { t: "Limits, the 81.3% outcome match story, architecture diagram", mins: 60 },
      { t: "Push and pin the repo", mins: 10 },
    ] },
  ],
};

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id } = rows[0];
const data = rows[0].data as AppState;
const nowIso = new Date().toISOString();
const CAREER = "7d582143-c06b-4212-b10a-b7b3c418cc45";

function planMd(p: Plan, name: string): string {
  const out = [`# Project plan: ${name}`, "", METHOD, "",
    "The same list is on the planner's project board (Career list). Tick it off there; this copy lives with the code.", ""];
  p.milestones.forEach((ms, mi) => {
    out.push(`## Milestone ${mi + 1}: ${ms}`, "");
    for (const part of p.parts.filter((x) => x.m === mi)) {
      out.push(`### ${part.title}`, "", `Done means: ${part.done}.`, "");
      for (const it of part.items) out.push(`- [${it.done ? "x" : " "}] ${it.t} (${it.mins} min${it.who === "claude" ? ", Claude does it" : ""})`);
      out.push("");
    }
  });
  return out.join("\n");
}

data.deleted = data.deleted ?? {};
let changed = false;
for (const p of [AW, MS]) {
  const proj = (data.projects ?? []).find((x) => p.match.test(x.name));
  if (!proj) { console.log(`no project matching ${p.match}`); continue; }
  if (proj.notes.includes(TAG)) { console.log(`${proj.name}: already on ${TAG}, skipped`); continue; }
  const old = data.tasks.filter((t) => t.projectId === proj.id);
  for (const t of old) data.deleted[t.id] = nowIso;
  data.tasks = data.tasks.filter((t) => t.projectId !== proj.id);
  proj.notes = `${p.notes}\n${TAG}`;
  proj.due = null;
  proj.features = p.parts.map((part) => ({ id: randomUUID(), title: `M${part.m + 1} ${part.title} (done: ${part.done})` }));
  proj.updatedAt = nowIso;
  console.log(`\n${proj.name}: removed ${old.length} old to-dos`);
  let n = 0;
  p.parts.forEach((part, pi) => part.items.forEach((it, ii) => {
    n++;
    const num = part.title.split(".")[0];
    const task: Task = {
      id: randomUUID(), title: `${p.short} ${num}.${ii + 1} ${it.t}`, notes: it.notes ?? "", listId: CAREER,
      tags: it.who === "claude" ? ["portfolio", "claude"] : ["portfolio"],
      priority: it.today ? 3 : part.m === 0 ? 2 : 1, day: it.today ? TODAY : null, time: null,
      duration: it.mins, deadline: null, kind: "flexible", status: it.done ? "done" : "todo",
      createdAt: nowIso, closedAt: it.done ? nowIso : null, updatedAt: nowIso,
      checklist: (it.steps ?? []).map((text, i) => ({ id: `${i}`, text, done: false })),
      projectId: proj.id, featureId: proj.features[pi].id, doing: null,
    };
    data.tasks.push(task);
    console.log(`  ${it.done ? "DONE      " : task.day ?? "          "} ${String(it.mins).padStart(3)}m  ${task.title}`);
  }));
  const hours = p.parts.flatMap((x) => x.items).reduce((s, x) => s + x.mins, 0) / 60;
  console.log(`  = ${p.parts.length} parts in ${p.milestones.length} milestones, ${n} to-dos, about ${Math.round(hours)} h`);
  if (apply) writeFileSync(`${p.folder}/PROJECT_PLAN.md`, planMd(p, proj.name));
  changed = true;
}
data.metaUpdatedAt = nowIso;

if (apply && changed) {
  mkdirSync(`${root}/backups`, { recursive: true });
  const { data: fresh } = await db.from("app_state").select("data").eq("user_id", user_id);
  writeFileSync(`${root}/backups/2026-11-24-before-data-projects-plan-v2.json`, JSON.stringify(fresh![0].data));
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("\nsaved. backup: backups/2026-11-24-before-data-projects-plan-v2.json");
} else console.log(apply ? "\nnothing to save" : "\ndry run, add --apply to save");
