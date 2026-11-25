// 25 Nov 2026: adds "Hints" (how to do it, and the traps) to every AdventureWorks to-do, in the planner
// (under the task's notes) and in C:/dev/adventureworks-erp/PROJECT_PLAN.md (as "Hint:" lines under each task).
// Steps, titles and ticks are left alone. Safe to run again: old hints are replaced, not doubled.
//   npx -y tsx C:/dev/planner/scripts/aw-hints.mts           (dry run)
//   npx -y tsx C:/dev/planner/scripts/aw-hints.mts --apply   (backs up, then saves)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import type { AppState } from "../src/lib/types";

const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const planFile = "C:/dev/adventureworks-erp/PROJECT_PLAN.md";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const apply = process.argv.includes("--apply");

const HINTS: Record<string, string[]> = {
  "0.1": [],
  "0.2": [],
  "1.1": [
    "Good questions start with Which, How much, or Is: 'Which product category brings in the most money?'",
    "Pick from what the data really has: region (territory), month, product category, customer type (Store or Individual), online or sales rep, discounts",
    "Ideas: top 10 customers by spend; online vs rep orders; which month is busiest; which category has the best margin (list price minus standard cost)",
    "Stuck? Ask 'what would a sales manager check every Monday morning?'",
  ],
  "1.2": [
    "draw.io is app.diagrams.net. Rectangles for each box, drag arrows between them",
    "File > Export as > PNG, save it as docs/data-flow.png",
    "Link it in DESIGN.md with: ![How the data moves](data-flow.png)",
  ],
  "1.3": [
    "One or two lines per decision is enough. Employers read this to see you thought before you built",
  ],
  "2.1": [
    "CSV is flat (one row per line). JSON is nested (an order holds its items inside it). That's why APIs use JSON",
    "Spot the modified_at column: it's what you'll use later to fetch only what changed",
  ],
  "2.2": [
    "Easiest: New connection > PostgreSQL > URL mode, paste jdbc:postgresql://localhost:5432/adventureworks_erp",
    "DBeaver only shows the database the connection names. That's why you only see Merseyside on your other one",
    "Try: SELECT * FROM sales.salesorderdetail WHERE salesorderid = 43659; one order, many item rows",
    "There's no LineTotal column. You work it out: unitprice * (1 - unitpricediscount) * orderqty",
  ],
  "2.3": [
    "Easiest place: http://localhost:4690/api/docs. Click GET /api/v1/customers, then Try it out",
    "There's no Authorize button. After Try it out, an x-api-key box appears with the others: paste the key there",
    "Set limit to 5, click Execute. 200 means it worked, 401 means the key is missing or wrong",
    "Page 2: copy modified_since and after_id from 'next' into their boxes, Execute again. That's what your script will do in a loop",
    "Then the same in Postman: GET the address, Headers tab, key X-API-Key, value your key, Send",
  ],
  "2.4": [
    "Use the column names the API gives you, not DBeaver's. The API renames them (customerid becomes id, modifieddate becomes modified_at)",
    "Only 5 tables: customers, products, inventory, sales_orders, order_lines (the lines come inside each order)",
    "Every one has id as its ID column and modified_at as its last changed column",
    "Inventory's id is product_id * 1000 + location_id, so each product at each location gets one number",
  ],
  "3.1": [
    "Open the SQL editor on the connection where you log in as postgres (the one showing Merseyside): right-click > SQL Editor > New script",
    "Alt+X runs the whole script, Ctrl+Enter runs only the line your cursor is on",
    "CREATE DATABASE won't run inside a transaction: check the toolbar says Auto (auto-commit)",
    "In the file you commit write PASSWORD 'change-me'. The real one only goes in .env, which git ignores",
    "Then a new DBeaver connection: database aw_warehouse, user aw_loader. Run CREATE SCHEMA raw; there",
  ],
  "3.2": [
    "Shape: CREATE TABLE raw._extract_state (endpoint text PRIMARY KEY, last_modified timestamptz, last_id bigint, last_run timestamptz, rows_loaded int);",
    "One row per endpoint (customers, products ...)",
    "To save it, use INSERT ... ON CONFLICT (endpoint) DO UPDATE SET ... so the same line works the first time and every time after",
  ],
  "4.1": [
    "Install: pip install requests psycopg[binary] python-dotenv (inside .venv), and add them to requirements.txt",
    "Start tiny: call with limit=5 and print the answer before you save anything",
    "The loop: params = {'limit': 500}. Repeat: get the page, save page['data'], stop if page['next'] is empty, else params = {**page['next'], 'limit': 500}",
    "Easy way to store rows: columns id, modified_at, payload jsonb (the whole row), _loaded_at, _batch_id. dbt unpacks payload later. Real teams do this",
    "Second run: start from the saved last_modified and last_id. Pass both, or you'll copy the last row again",
    "Save the state only after the rows are saved. If it crashes halfway, it redoes that page instead of skipping it",
    "ERP count to match: 19,820 customers (SELECT count(*) FROM sales.customer on the ERP connection)",
  ],
  "4.2": [
    "Don't copy-paste the customers code. Turn it into one function, extract(endpoint, table), and call it three times",
  ],
  "4.3": [
    "Each order has a 'lines' list. Take it out of the order (order.pop('lines')), save the order, then save each line",
    "Expect 31,465 orders and 121,317 lines, plus whatever the simulator has made",
  ],
  "4.4": [
    "Simulated orders have comment = 'SIMULATED'. Count them in the ERP and in your raw table",
    "Orders that changed status come through again. That's right: raw keeps every version, dbt keeps the newest",
  ],
  "4.5": [
    "Duplicate check: SELECT id, count(*) FROM raw.customers WHERE _batch_id = '<this run>' GROUP BY id HAVING count(*) > 1;",
    "Across runs the same id twice is normal (it changed). Inside one run it's a bug",
  ],
  "5.1": [
    "Install: pip install fastapi uvicorn. Run it with: uvicorn receiver:app --port 8001",
    "Headers it sends: X-ERP-Event, X-ERP-Delivery, X-ERP-Timestamp, X-ERP-Signature",
    "Check the signature on the raw bytes: body = await request.body(). Don't rebuild the JSON first, the bytes must be exactly the same",
    "Signature = 'sha256=' + HMAC-SHA256 of timestamp + '.' + body, using the secret. Compare with hmac.compare_digest",
  ],
  "5.2": [
    "Same message twice: X-ERP-Delivery is the same on retries. Make it UNIQUE and use ON CONFLICT DO NOTHING",
    "Retries come after 2 and 8 seconds, so stop your app, send a test event, and start it again within about 8 seconds",
  ],
  "5.3": [
    "Your address is http://localhost:8001/<your route>. Try /dev/echo first to see what a delivery looks like",
  ],
  "6.1": [
    "Inside .venv: pip install dbt-postgres. Then: dbt init aw_dbt",
    "The login lives in C:/Users/<you>/.dbt/profiles.yml: host localhost, port 5432, user aw_loader, dbname aw_warehouse, schema analytics",
    "dbt debug checks the connection works. Do that before anything else",
    "sources.yml goes in models/staging/ and lists your 5 raw tables",
  ],
  "6.2": [
    "One file per table, e.g. models/staging/stg_customers.sql, reading from {{ source('raw', 'customers') }}",
    "Newest version only: ROW_NUMBER() OVER (PARTITION BY id ORDER BY modified_at DESC, _loaded_at DESC) AS rn in a CTE, then WHERE rn = 1",
    "That's the window function part of the SQL video. Watch it before this task",
    "dbt run builds them. Check the result in DBeaver under the analytics schema",
  ],
  "6.3": [
    "In a .yml next to the models: columns: - name: id, tests: [unique, not_null]",
    "dbt test runs them. dbt docs generate then dbt docs serve opens your data dictionary in the browser",
  ],
  "7.1": [
    "Grain first: fact_sales is one row per order line. Join lines to their order for date, customer and territory",
    "dim_date: one row per day, make it with generate_series in Postgres",
    "Every dim has one row per thing (one per customer, one per product). Test the key is unique",
  ],
  "7.2": [
    "A singular test: a .sql file in tests/ that returns rows when the totals differ. No rows back means pass",
    "Compare sum of line_total in fact_sales with sum of subtotal on the orders",
  ],
  "7.3": [
    "freight is on sales_orders. Join it to the lines and SUM(freight) is too big, once per item",
    "Fix: total freight from the orders table, or split it across the lines by each line's share",
  ],
  "8.1": [
    "Snapshot with strategy timestamp, unique_key id, updated_at modified_at. The simulator updates modified_at when someone moves",
    "Run dbt snapshot, let the simulator run, run dbt snapshot again",
    "Look at dbt_valid_from and dbt_valid_to: the old address has an end date, the new one is open",
  ],
  "9.1": [
    "Charts: matplotlib in Python, Power BI, or even DBeaver's chart tab. Save each as a PNG in docs/answers/",
    "The sentence says what it means for the business, not what the chart is: 'Bikes are 85% of sales, so ...'",
  ],
  "10.1": [
    "Write it for someone with 2 minutes: picture at the top, what you built, one headline result",
  ],
  "10.2": [
    "GitHub profile > Customize your pins > tick adventureworks-erp",
  ],
};

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id } = rows[0];
const before = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
const nowIso = new Date().toISOString();

const proj = (data.projects ?? []).find((x) => /^AdventureWorks/.test(x.name));
if (!proj) throw new Error("No AdventureWorks project in the planner");
let problems = 0;
for (const [n, hints] of Object.entries(HINTS)) {
  const t = data.tasks.find((x) => x.projectId === proj.id && x.title.startsWith(`AW ${n} `));
  if (!t) { console.log(`  missing AW ${n}`); problems++; continue; }
  const base = (t.notes ?? "").split("\n\nHints:\n")[0];
  t.notes = hints.length ? `${base}\n\nHints:\n${hints.map((h) => `- ${h}`).join("\n")}` : base;
  t.updatedAt = nowIso;
  console.log(`  ${t.title}: ${hints.length} hints`);
}
if (problems) { console.log(`\n${problems} problems, nothing saved`); process.exit(1); }
data.metaUpdatedAt = nowIso;

// PROJECT_PLAN.md: drop old Hint lines, then put each task's hints after its last step.
const lines = readFileSync(planFile, "utf8").split("\n").filter((l) => !l.startsWith("  - Hint: "));
const out: string[] = [];
for (let i = 0; i < lines.length; i++) {
  out.push(lines[i]);
  const m = lines[i].match(/^- \[[ x]\] \*\*AW (\d+\.\d+) /);
  if (!m) continue;
  while (i + 1 < lines.length && lines[i + 1].startsWith("  - ")) out.push(lines[++i]);
  for (const h of HINTS[m[1]] ?? []) out.push(`  - Hint: ${h}`);
}
let md = out.join("\n");
const gitLine = "After each task: git add, git commit -m \"AW x.y what you did\", git push. Hints sit under each task's steps.";
if (!md.includes(gitLine)) md = md.replace(/(Tick things off there\.)\n/, `$1\n\n${gitLine}\n`);

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/2026-11-25-before-aw-hints.json`, before);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  writeFileSync(planFile, md);
  console.log("\nsaved. backup: backups/2026-11-25-before-aw-hints.json");
} else console.log("\ndry run, add --apply to save");
