// One-off (24 Nov 2026): the task lists for the two data portfolio projects, as kanban boards.
// Rewrites the parts (features) of "AdventureWorks ERP warehouse" and "Merseyside crime and deprivation"
// and adds their to-dos, undated, in order. Also writes PROJECT_PLAN.md into each project's folder.
//   npx -y tsx C:/dev/planner/scripts/data-projects-plan.mts           (dry run)
//   npx -y tsx C:/dev/planner/scripts/data-projects-plan.mts --apply   (backs up, then saves)
// Skips a project that already has to-dos.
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

type Item = { t: string; mins: number; who?: "you" | "claude"; today?: boolean; notes?: string; steps?: string[] };
type Part = { title: string; done: string; items: Item[] };
type Plan = { match: RegExp; short: string; folder: string; notes: string; method: string; parts: Part[] };

const METHOD =
  "Kanban (agile), not sprints: no team and no fixed deadline. The parts go in order because each one needs the one before " +
  "(that bit looks like waterfall), but inside a part you work the board: one card in Doing at a time, finish it, pull the next. " +
  "Each part ends with a 'done means' check, so you always know when to move on.";

const AW: Plan = {
  match: /^AdventureWorks/,
  short: "AW",
  folder: "C:/dev/adventureworks-erp",
  notes:
    "Practice project, do this one FIRST. A demo ERP (Microsoft's fictional AdventureWorks data) with screens, an API, exports, " +
    "webhooks and a live order simulator on http://localhost:4690. You build the data side: pull + push into raw, dbt, a star schema.\n" +
    "Code: C:/dev/adventureworks-erp. Scope: docs/ERP_APP_SCOPE.md. Plan: PROJECT_PLAN.md.\n" + METHOD,
  method: METHOD,
  parts: [
    {
      title: "0. Set up", done: "Read-only login works in DBeaver, repo is on GitHub",
      items: [
        { t: "Run db/readonly_login.sql as postgres (DBeaver, Alt+X)", mins: 10, today: true,
          notes: "C:\\dev\\adventureworks-erp\\db\\readonly_login.sql on your postgres connection. Then tell Claude so it restarts the ERP." },
        { t: "Make the adventureworks-erp GitHub repo, send Claude the link", mins: 10, today: true },
      ],
    },
    {
      title: "1. Explore the system", done: "You can explain the 5 sales tables and how an order and its lines join",
      items: [
        { t: "Click through the 5 ERP screens, download one CSV and one JSON", mins: 30 },
        { t: "Connect DBeaver as the read-only login, map the sales tables", mins: 45,
          steps: ["salesorderheader to salesorderdetail (one to many)", "customer, person, address", "product, productinventory", "Write the grain of each table in one line"] },
        { t: "Call /api/v1/sales-orders by hand (browser or curl) with the API key", mins: 20 },
      ],
    },
    {
      title: "2. Raw landing", done: "raw tables exist with audit columns and an empty watermark table",
      items: [
        { t: "Decide: separate warehouse database or raw schema (write why)", mins: 15 },
        { t: "Create raw tables + audit columns (_batch_id, _loaded_at, _source)", mins: 60,
          steps: ["raw.sales_orders", "raw.order_lines", "raw.customers", "raw.products", "raw.inventory"] },
        { t: "Create raw._extract_state (endpoint, watermark, last run, rows)", mins: 20 },
      ],
    },
    {
      title: "3. Extractor (pull)", done: "Incremental run after 5 min of simulator picks up exactly the new and changed orders",
      items: [
        { t: "Full pull: Python calls the API, pages with after_id, lands as-is", mins: 90 },
        { t: "Incremental pull on modified_since, watermark moves only after commit", mins: 90 },
        { t: "Test: simulator on 5 min, incremental run, counts match the ERP", mins: 30 },
      ],
    },
    {
      title: "4. Webhook receiver (push)", done: "Live order events land in raw with the signature checked",
      items: [
        { t: "FastAPI receiver: check the HMAC signature, land into raw.webhook_events", mins: 90 },
        { t: "Register it on the Integrations page, send a test event, read the log", mins: 20 },
      ],
    },
    {
      title: "5. dbt staging", done: "dbt build passes with tests on every staging model",
      items: [
        { t: "Set up dbt, sources.yml on the raw tables", mins: 45 },
        { t: "Staging models: latest version of each row (row_number on modifieddate)", mins: 90 },
        { t: "Tests: unique, not_null, relationships, accepted_values", mins: 45 },
      ],
    },
    {
      title: "6. Star schema", done: "fact_sales totals match the ERP to the penny",
      items: [
        { t: "fact_sales at order-line grain + dim_customer, dim_product, dim_date, dim_territory", mins: 120 },
        { t: "Reconciliation test: fact totals vs ERP / API totals", mins: 45 },
        { t: "Write up the order-lines double counting trap (header freight x lines)", mins: 30 },
      ],
    },
    {
      title: "7. Snapshot (changing customers)", done: "A customer who moved house shows both addresses with valid_from / valid_to",
      items: [
        { t: "dbt snapshot on customer address, let the simulator move people, show history", mins: 60 },
      ],
    },
    {
      title: "8. Write-up", done: "README a hiring manager can read in 2 minutes, pushed to GitHub",
      items: [
        { t: "README: diagram, what's sample / simulated / yours, screenshots, how to run", mins: 90 },
        { t: "Push to GitHub, pin the repo on your profile", mins: 10 },
      ],
    },
  ],
};

const MS: Plan = {
  match: /^Merseyside/,
  short: "MS",
  folder: "C:/dev/public-sector-data-platform",
  notes:
    "The big portfolio project, do it SECOND (after AdventureWorks). Real police.uk, deprivation and population data for Merseyside's 923 neighbourhoods.\n" +
    "Already done: data in, raw > staging > marts, 46 dbt tests passing, 45-query SQL workbook. Left: your own API over the two simulated police systems, " +
    "the extract, then analysis, Power BI and findings.\nCode: C:/dev/public-sector-data-platform. Plan: PROJECT_PLAN.md. Brief for the API: docs/SOURCE_SYSTEMS.md.\n" + METHOD,
  method: METHOD,
  parts: [
    {
      title: "0. Set up the source systems", done: "police_rms and ref_hub exist and police_rms.py check runs",
      items: [
        { t: "Run db/create_source_systems.sql as postgres (DBeaver, Alt+X)", mins: 10, today: true,
          notes: "C:\\dev\\public-sector-data-platform\\db\\create_source_systems.sql on your postgres connection. Then tell Claude 'done'." },
        { t: "Claude builds police_rms + ref_hub from the real data", mins: 15, who: "claude",
          notes: "ref_hub.py build, police_rms.py reset, advance --to 2026-06, check. Leaves 3 months to practise incremental pulls." },
      ],
    },
    {
      title: "1. Explore the systems", done: "You can draw both systems' tables and say which key joins them",
      items: [
        { t: "Connect DBeaver as extract_reader, look at rms and ref tables", mins: 45 },
        { t: "Read the traps in docs/SOURCE_SYSTEMS.md and query each one", mins: 45,
          steps: ["ASB reports with no crime_ref", "many rows on one updated_at", "stop_search has no LSOA", "2024 vs 2026 council codes"] },
      ],
    },
    {
      title: "2. Your API", done: "Every endpoint pages by after_id and filters by updated_since",
      items: [
        { t: "FastAPI app over police_rms as extract_reader: crime-reports, outcome-events, stop-searches", mins: 120 },
        { t: "Lookup endpoints: categories, outcome types, locations", mins: 45 },
        { t: "ref_hub endpoints: lsoas, deprivation, population", mins: 60 },
      ],
    },
    {
      title: "3. Extractor (ELT)", done: "After one advance, your pull matches rms.change_log",
      items: [
        { t: "Extractor lands each endpoint in raw.rms_* / raw.ref_* with audit columns", mins: 90 },
        { t: "Watermark table raw._extract_state, incremental on updated_at", mins: 60 },
        { t: "Advance one month, pull again, check against rms.change_log", mins: 30 },
      ],
    },
    {
      title: "4. dbt on the new sources", done: "Marts build from your extracted data and all tests pass",
      items: [
        { t: "Add raw.rms_* and raw.ref_* to _sources.yml, staging models with latest-row dedupe", mins: 90 },
        { t: "Pivot the long ref tables back to one row per LSOA", mins: 60 },
        { t: "Test: every location LSOA exists in ref (no foreign key across systems)", mins: 30 },
      ],
    },
    {
      title: "5. Analysis", done: "Three methods run with results written in plain English",
      items: [
        { t: "Hypothesis test: crime rate in most vs least deprived deciles", mins: 90 },
        { t: "Regression: crime rate on deprivation domains", mins: 90 },
        { t: "Clustering: types of neighbourhood", mins: 90 },
      ],
    },
    {
      title: "6. Power BI", done: "One report page a council manager understands without you",
      items: [
        { t: "Connect Power BI to the marts, build the KPIs and the map", mins: 120 },
        { t: "Screenshots into docs, .pbix kept local (git-ignored)", mins: 20 },
      ],
    },
    {
      title: "7. Write-up", done: "README findings, limits and how to run, pushed to GitHub",
      items: [
        { t: "5 findings + recommendations in the README", mins: 60 },
        { t: "Limits, the 81.3% outcome match story, architecture diagram", mins: 60 },
        { t: "Push and pin the repo", mins: 10 },
      ],
    },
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
  const out = [`# Project plan: ${name}`, "", `**How it's run:** ${p.method}`, "",
    "The same list is in the planner (Career list, project board), so tick it off there. This file is the copy that lives with the code.", ""];
  for (const part of p.parts) {
    out.push(`## ${part.title}`, "", `Done means: ${part.done}`, "");
    for (const it of part.items) out.push(`- [ ] ${it.t} (${it.mins} min${it.who === "claude" ? ", Claude does it" : ""})`);
    out.push("");
  }
  return out.join("\n");
}

let added = 0;
for (const p of [AW, MS]) {
  const proj = (data.projects ?? []).find((x) => p.match.test(x.name));
  if (!proj) { console.log(`no project matching ${p.match}`); continue; }
  if (data.tasks.some((t) => t.projectId === proj.id && t.status === "todo")) { console.log(`${proj.name}: already has to-dos, skipped`); continue; }
  proj.notes = p.notes;
  proj.due = null;
  proj.features = p.parts.map((part) => ({ id: randomUUID(), title: `${part.title} (done: ${part.done})` }));
  proj.updatedAt = nowIso;
  let n = 0;
  p.parts.forEach((part, pi) => {
    part.items.forEach((it, ii) => {
      n++;
      const task: Task = {
        id: randomUUID(), title: `${p.short} ${pi}.${ii + 1} ${it.t}`, notes: it.notes ?? "", listId: CAREER,
        tags: ["portfolio"], priority: it.today ? 3 : pi <= 1 ? 2 : 1, day: it.today ? TODAY : null, time: null,
        duration: it.mins, deadline: null, kind: "flexible", status: "todo", createdAt: nowIso, closedAt: null, updatedAt: nowIso,
        checklist: (it.steps ?? []).map((text, i) => ({ id: `${i}`, text, done: false })),
        projectId: proj.id, featureId: proj.features[pi].id, doing: null,
      };
      if (it.who === "claude") task.tags = ["portfolio", "claude"];
      data.tasks.push(task);
      console.log(`  ${task.day ?? "          "} ${String(it.mins).padStart(3)}m  ${task.title}`);
    });
  });
  added += n;
  const md = planMd(p, proj.name);
  if (apply) writeFileSync(`${p.folder}/PROJECT_PLAN.md`, md);
  console.log(`${proj.name}: ${p.parts.length} parts, ${n} to-dos, ${p.parts.flatMap((x) => x.items).reduce((s, x) => s + x.mins, 0) / 60} h`);
}
data.metaUpdatedAt = nowIso;

if (apply && added) {
  mkdirSync(`${root}/backups`, { recursive: true });
  const { data: fresh } = await db.from("app_state").select("data").eq("user_id", user_id);
  writeFileSync(`${root}/backups/2026-11-24-before-data-projects-plan.json`, JSON.stringify(fresh![0].data));
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("\nsaved. backup: backups/2026-11-24-before-data-projects-plan.json");
} else console.log(apply ? "\nnothing to save" : "\ndry run, add --apply to save");
