// One-off, 24 Nov 2026: Merseyside runs as stages, AdventureWorks as kanban (agreed with David).
//   npx -y tsx C:/dev/planner/scripts/set-project-methods.mts --apply
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AppState, ProjectMethod } from "../src/lib/types";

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
const now = new Date().toISOString();
const WANT: Record<string, ProjectMethod> = {
  "7bf5a245-7673-41c8-a8a4-3c4f1e2d6473": "stages", // Merseyside
  "a70d47a2-186c-4987-82f0-5b9299e29125": "kanban", // AdventureWorks
};
let changed = 0;
data.projects = (data.projects ?? []).map((p) => {
  const m = WANT[p.id];
  if (!m || p.method === m) return p;
  changed++;
  console.log(`${p.name}: ${p.method ?? "(none)"} -> ${m}`);
  return { ...p, method: m, updatedAt: now };
});
if (!changed) process.exit(console.log("nothing to change") ?? 0);
if (!apply) process.exit(console.log("dry run, add --apply") ?? 0);
writeFileSync(`${root}/backups/2026-11-24-before-methods.json`, JSON.stringify(rows[0].data));
const { error: e2 } = await db.from("app_state").upsert({ user_id, data, updated_at: now });
if (e2) throw e2;
console.log("saved");
