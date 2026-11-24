// v3, 24 Nov 2026: the same two project boards in plain English. Renames each to-do in place
// (matched by its number, e.g. "AW 1.1"), gives it how-to steps, renames the parts, rewrites the notes,
// and writes PROJECT_PLAN.md in each project folder. Ticked items stay ticked.
//   npx -y tsx C:/dev/planner/scripts/data-projects-plain.mts           (dry run)
//   npx -y tsx C:/dev/planner/scripts/data-projects-plain.mts --apply   (backs up, then saves)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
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

type Item = { n: string; t: string; steps: string[]; claude?: boolean };
type Part = { title: string; why: string; items: Item[] };
type Plan = { match: RegExp; short: string; folder: string; name: string; intro: string; next: string; words: [string, string][]; parts: Part[] };

const HOW_RUN =
  "How to work through it: do the tasks in number order. Only have one task on the go at a time. " +
  "Finish it, tick it, then start the next. The hours are a guess. Understanding each step matters more than speed.";

const AW: Plan = {
  match: /^AdventureWorks/, short: "AW", folder: "C:/dev/adventureworks-erp", name: "AdventureWorks warehouse (practice project)",
  intro:
    "There's a pretend company system (an ERP) running on your laptop at http://localhost:4690. It has orders, customers and products. " +
    "I built that part. It plays the company's system you've been given access to at work.\n\n" +
    "Your job: copy its data into your own database, clean it up, build reporting tables, and answer 5 business questions with it. " +
    "You build all of that yourself.",
  next: "AW 0.2: make the GitHub repo. Then AW 1.1: write the 5 business questions.",
  words: [
    ["ERP", "the company's main system: orders, customers, products, stock"],
    ["API", "a web address your code calls to get data from the ERP, instead of clicking Download"],
    ["Warehouse", "your own database where you keep the copies and build the reporting tables"],
    ["Raw", "the first copy, exactly as it came from the ERP, never edited"],
    ["dbt", "a tool that runs your SQL to turn the raw copies into clean tables, and tests them"],
    ["Webhook", "the ERP messaging your app the moment something changes, instead of you asking"],
  ],
  parts: [
    { title: "0. Set up", why: "Get access and somewhere to save your work.", items: [
      { n: "0.1", t: "Run the read-only login script", steps: ["Done already"] },
      { n: "0.2", t: "Make a GitHub repo for this project", steps: [
        "github.com, then New repository", "Name it adventureworks-erp, leave it empty (no README)", "Send Claude the link so it can push the code"] },
    ] },
    { title: "1. Plan what you're building", why: "Decide what the warehouse is for before you build it.", items: [
      { n: "1.1", t: "Write 5 questions the business wants answered", steps: [
        "In Cursor, make a new file: docs/DESIGN.md", "Write 5 questions a sales manager would ask, e.g. 'Which region sells the most each month?'",
        "Under each one, one line on why they'd want to know", "These decide what you build: if a table doesn't help answer one, skip it"] },
      { n: "1.2", t: "Draw how the data moves", steps: [
        "Boxes and arrows: ERP > your copy script > your warehouse > dbt > reporting tables > answers", "Use draw.io (free, in the browser) or draw it on paper and take a photo",
        "Save the picture in docs/ and link it in DESIGN.md"] },
      { n: "1.3", t: "Write down your choices and why", steps: [
        "Add a 'Decisions' heading to DESIGN.md", "Your own database for the warehouse, apart from the ERP. Why: you never touch the company's system",
        "Copy first, clean later. Why: you always keep the untouched copy", "After the first copy, only fetch what changed. Why: faster, and it's how real jobs run"] },
    ] },
    { title: "2. Get to know the ERP", why: "You can't copy data you don't understand.", items: [
      { n: "2.1", t: "Click around the ERP", steps: [
        "Open http://localhost:4690 and visit all 5 pages", "On Integrations, download customers as CSV and as JSON", "Open both files and see how they differ"] },
      { n: "2.2", t: "Look at the ERP's tables in DBeaver", steps: [
        "New connection: localhost, port 5432, database adventureworks_erp, user aw_readonly (details under Connect on the Integrations page)",
        "Open sales.salesorderheader (orders) and sales.salesorderdetail (the items on each order)",
        "Find the column that links them (salesorderid)", "For each table write one line: 'one row = one order', 'one row = one item on an order'"] },
      { n: "2.3", t: "Try the API by hand", steps: [
        "Copy the API key from the Integrations page", "In PowerShell, run the example call shown on that page",
        "Look at 'next' at the bottom of the answer: that's how you ask for the next page"] },
      { n: "2.4", t: "Make a list of the tables you'll copy", steps: [
        "New file docs/source_dictionary.md", "For each table: its name, 'one row = ...', its ID column, its 'last changed' column"] },
    ] },
    { title: "3. Build your own warehouse", why: "Your own database to copy into. You write this, not Claude.", items: [
      { n: "3.1", t: "Write the SQL that creates your warehouse", steps: [
        "New file db/warehouse_setup.sql", "CREATE ROLE aw_loader LOGIN PASSWORD '...'; then CREATE DATABASE aw_warehouse OWNER aw_loader;",
        "Keep the real password in .env, put a placeholder in the file you commit", "Run it in DBeaver on your postgres connection (Alt+X)",
        "Connect to aw_warehouse as aw_loader and run CREATE SCHEMA raw;"] },
      { n: "3.2", t: "Make a table that remembers where you got to", steps: [
        "In aw_warehouse: raw._extract_state with columns endpoint, last_modified, last_id, last_run, rows_loaded",
        "Each run reads it to know where it stopped last time, and updates it at the end"] },
    ] },
    { title: "4. Copy the data in, one table at a time", why: "Get one table fully working before starting the next.", items: [
      { n: "4.1", t: "Customers, start to finish", steps: [
        "Make raw.customers: the columns the API gives you, plus _loaded_at and _batch_id",
        "Write extract.py: call /api/v1/customers, keep asking for the next page until there isn't one, save every row",
        "Check: rows in raw.customers = customers in the ERP", "Save where you stopped in raw._extract_state",
        "Run it again: it should copy 0 rows, because nothing changed"] },
      { n: "4.2", t: "Products and stock, the same way", steps: ["Same steps as customers, for /api/v1/products and /api/v1/inventory"] },
      { n: "4.3", t: "Orders and the items on them", steps: [
        "Each order comes with its items inside it", "Orders go in raw.sales_orders, items in raw.order_lines", "Check both counts against the ERP"] },
      { n: "4.4", t: "Test with live orders", steps: [
        "Start the simulator on the Integrations page, wait 5 minutes", "Run extract.py", "New orders copied should equal new orders the ERP made"] },
      { n: "4.5", t: "Add a quick data check after each run", steps: [
        "Print or save: rows copied, empty values in ID columns, duplicate IDs", "If something looks wrong, stop and find out why before going on"] },
    ] },
    { title: "5. Catch live updates (webhooks)", why: "The ERP tells you about changes straight away, so you don't have to keep asking.", items: [
      { n: "5.1", t: "Build a small app that receives the messages", steps: [
        "A small FastAPI app with one address the ERP can send to", "Check the signature on each message (proves it really came from the ERP)",
        "Save each message into raw.webhook_events"] },
      { n: "5.2", t: "Test what happens when things go wrong", steps: [
        "Wrong signature: must be refused", "Same message twice: saved once", "Stop your app, let the ERP retry, start it again: the message still arrives"] },
      { n: "5.3", t: "Connect it to the ERP", steps: [
        "Integrations page, Webhooks: add your app's address", "Click Send test event", "The delivery log should say 200 (that means it arrived)"] },
    ] },
    { title: "6. Clean the data (dbt)", why: "Turn the raw copies into tidy tables you can trust.", items: [
      { n: "6.1", t: "Set up dbt and point it at your raw tables", steps: [
        "pip install dbt-postgres, then dbt init", "Point it at aw_warehouse", "List your raw tables in sources.yml"] },
      { n: "6.2", t: "Make one clean table per raw table", steps: [
        "Keep only the newest version of each row (the same order can be copied twice after it changes)", "Tidy column names and types"] },
      { n: "6.3", t: "Add tests and descriptions", steps: [
        "Tests: IDs unique and never empty", "A one-line description for each column", "Run dbt docs generate: that's your data dictionary"] },
    ] },
    { title: "7. Build the reporting tables", why: "One big sales table with small tables around it, so questions are easy to answer.", items: [
      { n: "7.1", t: "Build the sales table and the tables around it", steps: [
        "fact_sales: one row per item sold", "Around it: dim_customer, dim_product, dim_date, dim_territory (region)"] },
      { n: "7.2", t: "Prove the totals match the ERP", steps: ["A dbt test: total sales in your tables = total sales in the ERP, to the penny"] },
      { n: "7.3", t: "Write up the double counting trap", steps: [
        "Shipping cost is on the order, not on each item", "Join it to the items and it gets counted once per item",
        "Show the wrong number, the right number, and how you fixed it"] },
    ] },
    { title: "8. Keep history when customers move", why: "When an address changes, keep the old one too, with dates.", items: [
      { n: "8.1", t: "Track address changes over time", steps: [
        "A dbt snapshot on customer addresses", "Let the simulator move a few people", "Show one customer with the old and new address and the dates of each"] },
    ] },
    { title: "9. Answer the 5 questions", why: "The point of the whole thing.", items: [
      { n: "9.1", t: "Answer your 5 questions", steps: ["One SQL query on your reporting tables for each question", "One chart each", "One sentence each saying what it shows"] },
    ] },
    { title: "10. Write it up", why: "So an employer gets it in 2 minutes.", items: [
      { n: "10.1", t: "Write the README", steps: [
        "What it is in 3 lines, and the picture from 1.2", "What's Microsoft's sample data, what's simulated, what you built",
        "Test results and the totals check", "Screenshots, and how to run it"] },
      { n: "10.2", t: "Push to GitHub and pin it", steps: ["Push", "Pin the repo on your GitHub profile"] },
    ] },
  ],
};

const MS: Plan = {
  match: /^Merseyside/, short: "MS", folder: "C:/dev/public-sector-data-platform", name: "Merseyside crime and deprivation (main project)",
  intro:
    "Do this one after AdventureWorks. It's real police and neighbourhood data for Merseyside.\n\n" +
    "Already done: the data is loaded, cleaned and tested, and the SQL workbook exists. " +
    "New part: there will be two pretend police systems on your laptop holding that same data. I build those. " +
    "You build the API that reads from them, copy the data into your warehouse, then do the analysis, the Power BI report and the write-up.",
  next: "Nothing until AdventureWorks is done. Then MS 0.1: run the setup script and tell Claude 'done'.",
  words: [
    ["police_rms", "the pretend police records system: crimes, outcomes, stop and searches"],
    ["ref_hub", "the pretend reference system: neighbourhoods, deprivation scores, population"],
    ["API", "a small web app you build that hands out the data from those two systems"],
    ["Raw", "your first copy, exactly as it came, never edited"],
    ["dbt", "the tool that turns raw copies into clean tested tables (you've used it here already)"],
    ["LSOA", "a small neighbourhood of about 1,500 people. Merseyside has 923"],
  ],
  parts: [
    { title: "0. Set up the police systems", why: "Create the two systems you'll copy from.", items: [
      { n: "0.1", t: "Run the setup script", steps: [
        "DBeaver, your postgres connection", "Open C:\\dev\\public-sector-data-platform\\db\\create_source_systems.sql", "Press Alt+X", "Tell Claude 'done'"] },
      { n: "0.2", t: "Claude fills the two police systems", steps: ["Claude does this, about 15 minutes"], claude: true },
    ] },
    { title: "1. Plan what you're building", why: "Decide how the copying will work before you build it.", items: [
      { n: "1.1", t: "Write down your choices and why", steps: [
        "New file docs/DESIGN_EXTRACT.md", "Copy first, clean later", "Fetch in pages by ID, and only what changed since last time",
        "Use report_id as the ID, because some reports (anti-social behaviour) have no crime ID"] },
      { n: "1.2", t: "Update the picture of how the data moves", steps: [
        "Two police systems > your API > your raw copy > dbt > reporting tables > Power BI", "Save it in docs/"] },
    ] },
    { title: "2. Get to know the police systems", why: "You can't copy data you don't understand.", items: [
      { n: "2.1", t: "Look at both systems in DBeaver", steps: [
        "Connect as extract_reader (password is SRC_READER_PASSWORD in .env)", "Databases police_rms and ref_hub",
        "For each table write one line: 'one row = ...'"] },
      { n: "2.2", t: "Find the traps with one query each", steps: [
        "Reports with no crime ID (anti-social behaviour)", "Lots of rows changed at exactly the same time",
        "Stop and searches have no neighbourhood code, only a map point", "Council codes from 2024 and 2026 that don't match"] },
      { n: "2.3", t: "Make a list of the tables you'll copy", steps: ["For each: name, 'one row = ...', its ID column, its 'last changed' column"] },
    ] },
    { title: "3. Small lists first, start to finish", why: "Get one easy thing fully working first.", items: [
      { n: "3.1", t: "Build your API with the 3 small lists", steps: [
        "A FastAPI app that logs in as extract_reader", "Addresses: /rms/crime-categories, /rms/outcome-types, /rms/locations", "Open each in your browser to check"] },
      { n: "3.2", t: "Copy them into your raw tables", steps: ["Your copy script calls your API and saves into raw.rms_...", "Check the counts match"] },
    ] },
    { title: "4. Crimes, only what changed", why: "The real skill: after the first copy, fetch only what's new or changed.", items: [
      { n: "4.1", t: "Add crimes to your API", steps: ["/rms/crime-reports with 'changed since' and 'after ID' options", "Hand out a page at a time"] },
      { n: "4.2", t: "Make your copy script remember where it stopped", steps: ["A table raw._extract_state, the same idea as AdventureWorks", "Update it only after the copy has saved"] },
      { n: "4.3", t: "Move the system on a month and check", steps: [
        "Run python source_systems/police_rms.py advance (one month of new and changed crimes)", "Run your copy again",
        "Compare with rms.change_log, which says how many should have changed"] },
    ] },
    { title: "5. Outcomes and stop searches", why: "Same pattern, two more tables.", items: [
      { n: "5.1", t: "Add outcomes and stop searches, start to finish", steps: ["API address, copy, count check, run again", "Outcomes are never edited, only added, so 'changed since' uses created_at"] },
    ] },
    { title: "6. Neighbourhood data", why: "The reference system: areas, deprivation, population.", items: [
      { n: "6.1", t: "Add the neighbourhood data, start to finish", steps: ["API addresses for lsoas, deprivation, population", "Copy into raw.ref_...", "Check the counts"] },
    ] },
    { title: "7. Clean it with dbt", why: "Point your existing dbt work at the new copies.", items: [
      { n: "7.1", t: "Make dbt read your new raw tables", steps: ["Add them to _sources.yml", "Clean tables that keep only the newest version of each row"] },
      { n: "7.2", t: "Turn the long tables back into one row per neighbourhood", steps: ["The reference system stores one row per area per measure", "Pivot it to one row per area"] },
      { n: "7.3", t: "Test every neighbourhood code exists", steps: ["Every location's LSOA must exist in the reference data", "The two systems aren't linked, so your test is the only check"] },
      { n: "7.4", t: "Prove the totals match the old way", steps: ["Same crime totals from the new route as from the file loading you did before"] },
    ] },
    { title: "8. Analysis", why: "Answer the actual question: how does crime relate to deprivation?", items: [
      { n: "8.1", t: "Is crime higher in the poorest areas?", steps: ["Compare the most and least deprived 10% of areas", "A statistical test says if the gap is real or chance"] },
      { n: "8.2", t: "Which kinds of deprivation go with more crime?", steps: ["Regression: crime rate against income, jobs, housing and so on", "Write what each result means in one sentence"] },
      { n: "8.3", t: "Group neighbourhoods into types", steps: ["Clustering: let the data sort areas into a few groups", "Give each group a plain name"] },
    ] },
    { title: "9. Power BI report", why: "One page a council manager can read without you there.", items: [
      { n: "9.1", t: "Build the report", steps: ["Connect Power BI to the reporting tables", "A few headline numbers and a map"] },
      { n: "9.2", t: "Save screenshots", steps: ["Screenshots into docs/", "The .pbix file stays on your laptop (it's too big for git)"] },
    ] },
    { title: "10. Write it up", why: "So an employer gets it in 2 minutes.", items: [
      { n: "10.1", t: "Write 5 findings and what to do about them", steps: ["In the README, one short paragraph each"] },
      { n: "10.2", t: "Write the limits and the picture", steps: [
        "What the data can't tell you", "The outcome mismatch story (81.3% match, and why the rest don't)", "The picture of how the data moves"] },
      { n: "10.3", t: "Push to GitHub and pin it", steps: ["Push", "Pin the repo on your profile"] },
    ] },
  ],
};

function planMd(p: Plan, done: Set<string>): string {
  const out = [`# ${p.name}: the plan`, "", "## What this is", "", p.intro, "", "## What to do next", "", p.next, "",
    "## Words used here", "", "| Word | Means |", "|---|---|", ...p.words.map(([w, m]) => `| ${w} | ${m} |`), "",
    "## How to work through it", "", HOW_RUN, "", "The same list is in your planner (Career list, project board). Tick things off there.", ""];
  for (const part of p.parts) {
    out.push(`## ${part.title}`, "", part.why, "");
    for (const it of part.items) {
      out.push(`- [${done.has(it.n) ? "x" : " "}] **${p.short} ${it.n} ${it.t}**${it.claude ? " (Claude does this)" : ""}`);
      for (const s of it.steps) out.push(`  - ${s}`);
    }
    out.push("");
  }
  return out.join("\n");
}

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id } = rows[0];
const data = rows[0].data as AppState;
const nowIso = new Date().toISOString();

let problems = 0;
const mds: [string, string][] = [];
for (const p of [AW, MS]) {
  const proj = (data.projects ?? []).find((x) => p.match.test(x.name))!;
  const tasks = data.tasks.filter((t) => t.projectId === proj.id);
  const done = new Set<string>();
  const parts = p.parts;
  if (proj.features.length !== parts.length) { console.log(`${proj.name}: ${proj.features.length} parts on the board, ${parts.length} here`); problems++; continue; }
  proj.features = proj.features.map((f, i) => ({ ...f, title: parts[i].title }));
  proj.notes = `${p.intro}\n\nNext: ${p.next}\n\n${HOW_RUN}\nCode: ${p.folder}. Plan in plain English: PROJECT_PLAN.md.\n[plan v3]`;
  proj.updatedAt = nowIso;
  for (const part of parts) for (const it of part.items) {
    const prefix = `${p.short} ${it.n} `;
    const t = tasks.find((x) => x.title.startsWith(prefix));
    if (!t) { console.log(`  missing ${prefix}`); problems++; continue; }
    if (t.status === "done") done.add(it.n);
    t.title = `${prefix}${it.t}`;
    t.notes = `${part.why}${it.claude ? " Claude does this one." : ""}`;
    const old = new Map((t.checklist ?? []).map((c) => [c.text, c.done]));
    t.checklist = it.steps.map((text, i) => ({ id: `${i}`, text, done: old.get(text) ?? t.status === "done" }));
    t.updatedAt = nowIso;
    console.log(`  ${t.status === "done" ? "x" : " "} ${t.title}  (${it.steps.length} steps)`);
  }
  mds.push([`${p.folder}/PROJECT_PLAN.md`, planMd(p, done)]);
}
data.metaUpdatedAt = nowIso;
if (problems) { console.log(`\n${problems} problems, nothing saved`); process.exit(1); }

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  const { data: fresh } = await db.from("app_state").select("data").eq("user_id", user_id);
  writeFileSync(`${root}/backups/2026-11-24-before-data-projects-plain.json`, JSON.stringify(fresh![0].data));
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  for (const [f, md] of mds) writeFileSync(f, md);
  console.log("\nsaved. backup: backups/2026-11-24-before-data-projects-plain.json");
} else console.log("\ndry run, add --apply to save");
