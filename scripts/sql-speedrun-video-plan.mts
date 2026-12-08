// Replaces the SQL speedrun practice to-dos with the video's real sections (25 Nov 2026).
//   npx -y tsx C:/dev/planner/scripts/sql-speedrun-video-plan.mts --apply
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import type { AppState, Task } from "../src/lib/types";
const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
  .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
const apply = process.argv.includes("--apply");
const PERSONAL = "baab5acd-c535-4ae1-b579-69b26859cf3d";
const NOTES = "Notes: C:\dev\sql-speedrun\video-notes.md (section ";
type S = { title: string; mins: number; video: string; demo?: string; done?: boolean; steps: string[] };
const S: S[] = [
  { title: "Create the database and schema", video: "0:06-0:17", mins: 20, done: true, steps: [
    "CREATE DATABASE ecommerce_db;", "Switch the editor dropdown to ecommerce_db", "CREATE SCHEMA ecommerce;", "Refresh (F5) and open Schemas"] },
  { title: "First table, data types, constraints", video: "0:17-0:39", mins: 35, steps: [
    "Switch the dropdown to the ecommerce schema", "CREATE TABLE ecommerce.customers (...)", "Learn VARCHAR / TEXT / INT / SERIAL / TIMESTAMP / BOOLEAN",
    "Learn NOT NULL, UNIQUE, PRIMARY KEY, FOREIGN KEY, CHECK, DEFAULT, ON DELETE CASCADE"] },
  { title: "Data model (ERD) in Lucidchart", video: "0:39-0:51", mins: 25, steps: [
    "Draw customers, orders, products, categories", "Mark PK / FK and data types", "Add crow's foot lines (one / zero or many)"] },
  { title: "Create all 4 tables and insert the data", video: "0:51-0:59", mins: 20, steps: [
    "Run the CREATE TABLEs from create_tables.sql (skip line 1)", "Run the INSERTs", "SELECT * from each table to check"] },
  { title: "Checkpoint 1: DDL, DML, transactions", video: "0:59-1:30", demo: "commands_demo.sql", mins: 45, steps: [
    "TRUNCATE then DROP categories, re-create it", "ALTER TABLE products ADD COLUMN category_id", "UPDATE products SET category_id = 1", "DELETE a customer",
    "BEGIN / ROLLBACK / COMMIT", "SAVEPOINT and ROLLBACK TO SAVEPOINT"] },
  { title: "Checkpoint 2: SELECT, filters, GROUP BY", video: "1:30-2:02", demo: "commands_demo2.sql", mins: 45, steps: [
    "WHERE with = <> > < >= <=", "BETWEEN, LIKE, IN", "AND / OR / NOT", "ORDER BY, LIMIT, OFFSET, FETCH",
    "COUNT, SUM, AVG, MIN, MAX", "GROUP BY + HAVING (and the GROUP BY rule)"] },
  { title: "Checkpoint 3: NULLs, CASE, functions", video: "2:02-2:36", demo: "commands_demo3.sql", mins: 45, steps: [
    "IS NULL, COALESCE, NULLIF", "CASE inside an UPDATE", "LOWER, UPPER, CONCAT, SUBSTRING, LENGTH, REPLACE",
    "ROUND, CEIL, FLOOR, ABS, POWER, RANDOM", "CURRENT_DATE, AGE, EXTRACT, NOW, DATE_TRUNC"] },
  { title: "Checkpoint 4: subqueries, joins, UNION", video: "2:36-3:01", demo: "commands_demo4.sql", mins: 40, steps: [
    "Subquery, correlated subquery with EXISTS, derived table", "INNER, LEFT, RIGHT, FULL, CROSS JOIN", "UNION, UNION ALL, INTERSECT, EXCEPT"] },
  { title: "Checkpoint 5: CTEs and window functions", video: "3:01-3:14", demo: "commands_demo5.sql", mins: 30, steps: [
    "WITH ... AS (CTE), then a second CTE", "ROW_NUMBER, RANK vs DENSE_RANK", "LAG, LEAD, NTILE", "SUM / AVG / COUNT OVER (PARTITION BY)"] },
  { title: "Checkpoint 6: views, functions, procedures", video: "3:14-3:34", demo: "commands_demo6.sql", mins: 40, steps: [
    "CREATE VIEW", "CREATE MATERIALIZED VIEW + REFRESH", "Function fn_calculate_total", "Procedure with CALL + RAISE NOTICE", "EXCEPTION WHEN division_by_zero"] },
  { title: "10 exercises (answers hidden)", video: "3:34", mins: 40, steps: [
    "Questions are the comments in answers_practice_exercises.sql", "Write your own answer first, then compare"] },
  { title: "5 harder queries of your own", video: "after", mins: 45, steps: [
    "Rank customers by spend", "Running total of orders by date", "Products never ordered (LEFT JOIN + IS NULL)", "A CTE + window function together", "Monthly sales with DATE_TRUNC"] },
];
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const before = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
const proj = data.projects.find((p) => p.name === "SQL speedrun practice");
if (!proj) throw new Error("project missing");
const now = new Date().toISOString();
data.deleted = data.deleted ?? {};
const old = data.tasks.filter((t) => t.projectId === proj.id);
for (const t of old) data.deleted[t.id] = now;
data.tasks = data.tasks.filter((t) => t.projectId !== proj.id);
proj.features = S.map((s, i) => ({ id: randomUUID(), title: `${i + 1}. ${s.title} (video ${s.video})` }));
proj.notes = "Follows the YouTube SQL speedrun (3h36m, 6 checkpoints). Work on the 'Postgres (YouTube / new databases)' connection, database ecommerce_db, schema ecommerce.\n" +
  "Step-by-step notes with the SQL: C:/dev/sql-speedrun/video-notes.md. Demo files: C:/dev/sql-speedrun/commands_demo*.sql. Transcript: video/transcript.txt.";
proj.updatedAt = now;
S.forEach((s, i) => {
  const t: Task = {
    id: randomUUID(), title: `SQL ${i + 1}. ${s.title}`, listId: PERSONAL, tags: ["sql"],
    notes: `Video ${s.video}.${s.demo ? ` His file: ${s.demo}.` : ""} ${NOTES}${i + 2}).`,
    priority: i === 1 ? 3 : 1, day: null, time: null, duration: s.mins, deadline: null, kind: "flexible",
    status: s.done ? "done" : "todo", createdAt: now, closedAt: s.done ? now : null, updatedAt: now,
    checklist: s.steps.map((text, k) => ({ id: `${k}`, text, done: !!s.done })), projectId: proj.id, featureId: proj.features[i].id, doing: null,
  };
  data.tasks.push(t);
  console.log(`${s.done ? "DONE" : "    "} ${String(s.mins).padStart(3)}m ${t.title}`);
});
data.metaUpdatedAt = now;
console.log(`removed ${old.length} old to-dos`);
if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/2026-11-25-before-sql-video-plan.json`, before);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", rows[0].user_id);
  if (e2) throw e2;
  console.log("saved");
} else console.log("dry run");
