// Gives the SQL speedrun to-dos codes the notes sync understands ("SQL 2.", becomes "SQL 2"), like "AW 2.3",
// and writes docs/notes.md (his build log in the repo) with one header per to-do. 25 Nov 2026.
//   npx -y tsx C:/dev/planner/scripts/sql-speedrun-codes.mts --apply
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import type { AppState } from "../src/lib/types";
const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
  .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
const apply = process.argv.includes("--apply");
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const before = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
const proj = data.projects.find((p) => p.name === "SQL speedrun practice");
if (!proj) throw new Error("project missing");
const now = new Date().toISOString();
const tasks = data.tasks.filter((t) => t.projectId === proj.id)
  .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
for (const t of tasks) {
  const nt = t.title.replace(/^SQL (\d+)\.\s+/, "SQL $1 ");
  if (nt !== t.title) { t.title = nt; t.updatedAt = now; }
  console.log(t.title);
}
data.metaUpdatedAt = now;
const log = `${proj.folder}/docs/notes.md`;
const text = [
  "# SQL speedrun build log", "",
  "One header per to-do from the planner. Write what you did and saw underneath, then the screenshot.",
  "Whatever you write under a header shows up as a note on that to-do in the planner, and notes you add",
  "in the planner land here under the right header.", "",
  "To add a screenshot: Win+Shift+S, click under the header, Ctrl+V. Save it in `docs/screenshots/build/`",
  "and start the name with the to-do number, e.g. `SQL-2-customers-table.png`. Never capture a password.", "",
  ...tasks.flatMap((t) => [`## ${t.title}`, "", ""]),
].join("\n");
if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/2026-11-25-before-sql-codes.json`, before);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", rows[0].user_id);
  if (e2) throw e2;
  mkdirSync(`${proj.folder}/docs/screenshots/build`, { recursive: true });
  if (!existsSync(log)) writeFileSync(log, text);
  console.log(`saved, build log at ${log}`);
} else console.log("dry run");
