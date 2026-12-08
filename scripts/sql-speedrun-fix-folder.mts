// Fixes the SQL speedrun project's folder (saved as "C:devsql-speedrun", the backslashes eaten) and the same
// slip in its to-do notes. 25 Nov 2026.   npx -y tsx C:/dev/planner/scripts/sql-speedrun-fix-folder.mts
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AppState } from "../src/lib/types";
const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
  .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]));
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const before = JSON.stringify(rows[0].data);
const data = rows[0].data as AppState;
const proj = data.projects.find((p) => p.name === "SQL speedrun practice")!;
const now = new Date().toISOString();
console.log("folder was:", JSON.stringify(proj.folder));
proj.folder = "C:/dev/sql-speedrun";
proj.updatedAt = now;
for (const t of data.tasks.filter((t) => t.projectId === proj.id)) {
  const n = (t.notes ?? "").replace(/C:devsql-speedrun[\s\S]?ideo-notes\.md/g, "C:/dev/sql-speedrun/video-notes.md");
  if (n !== t.notes) { t.notes = n; t.updatedAt = now; }
}
data.metaUpdatedAt = now;
writeFileSync(`${root}/backups/2026-11-25-before-sql-folder-fix-2.json`, before);
const { error: e2 } = await db.from("app_state").update({ data, updated_at: now }).eq("user_id", rows[0].user_id);
if (e2) throw e2;
console.log("folder now:", proj.folder);
console.log("sample note:", data.tasks.find((t) => t.projectId === proj.id)?.notes);
