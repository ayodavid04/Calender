// Adds "SQL speedrun practice" as a Personal project (stages), files in C:/dev/sql-speedrun. 25 Nov 2026.
//   npx -y tsx C:/dev/planner/scripts/add-sql-speedrun.mts --apply
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import type { AppState, Task, Project } from "../src/lib/types";
const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
  .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
const apply = process.argv.includes("--apply");
const TODAY = "2026-11-25";
const PERSONAL = "baab5acd-c535-4ae1-b579-69b26859cf3d";
const NAME = "SQL speedrun practice";
const parts: { title: string; items: { t: string; mins: number; today?: boolean; notes?: string }[] }[] = [
  { title: "1. Set up", items: [
    { t: "Run setup.ps1 (makes ecommerce_db)", mins: 5, today: true, notes: "powershell -ExecutionPolicy Bypass -File C:\dev\sql-speedrun\setup.ps1 - asks for your postgres password." },
    { t: "Connect DBeaver to ecommerce_db", mins: 5, today: true, notes: "PostgreSQL, localhost 5432, database ecommerce_db, user postgres. Then File > Open File for the .sql files." },
  ] },
  { title: "2. Learn", items: [
    { t: "Skim SQL_speedrun.pptx", mins: 20 },
    { t: "commands_demo.sql: create, alter, update, delete, transactions", mins: 20, notes: "Run line by line (Ctrl+Enter). It drops and truncates tables." },
    { t: "commands_demo2 + 3", mins: 25 },
    { t: "commands_demo4 + 5", mins: 30 },
    { t: "commands_demo6", mins: 20 },
  ] },
  { title: "3. Practise", items: [
    { t: "10 exercises without looking at the answers", mins: 40, notes: "Questions are the comment lines in answers_practice_exercises.sql. Cover the answers, write your own, then compare." },
    { t: "Make 5 harder ones yourself: CTE, window function, LEFT JOIN with nulls", mins: 45, notes: "e.g. rank customers by spend, running total of orders, products never ordered." },
  ] },
];
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id } = rows[0];
const before = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
if (data.projects.some((p) => p.name === NAME)) { console.log("already there"); process.exit(0); }
const now = new Date().toISOString();
const proj: Project = {
  id: randomUUID(), clientId: null, name: NAME, status: "active", start: TODAY, due: null, listId: PERSONAL,
  notes: "Beginner SQL course from github.com/Jay61616/SQL-speedrun (not mine). Slides + a small Postgres shop database (customers, products, orders) to practise on.\nFiles: C:/dev/sql-speedrun (README.md says how).",
  features: parts.map((p) => ({ id: randomUUID(), title: p.title })), log: [], method: "stages",
  links: [{ id: randomUUID(), label: "GitHub repo", url: "https://github.com/Jay61616/SQL-speedrun" }],
  folder: "C:\dev\sql-speedrun", createdAt: now, updatedAt: now,
};
data.projects.push(proj);
parts.forEach((p, pi) => p.items.forEach((it, ii) => {
  const task: Task = {
    id: randomUUID(), title: `SQL ${pi + 1}.${ii + 1} ${it.t}`, notes: it.notes ?? "", listId: PERSONAL, tags: ["sql"],
    priority: it.today ? 3 : 1, day: it.today ? TODAY : null, time: null, duration: it.mins, deadline: null, kind: "flexible",
    status: "todo", createdAt: now, closedAt: null, updatedAt: now, checklist: [], projectId: proj.id, featureId: proj.features[pi].id, doing: null,
  };
  data.tasks.push(task);
  console.log(`${task.day ?? "          "} ${String(it.mins).padStart(3)}m ${task.title}`);
}));
data.metaUpdatedAt = now;
if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/2026-11-25-before-sql-speedrun.json`, before);
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", user_id);
  if (e2) throw e2;
  console.log("saved");
} else console.log("dry run");
