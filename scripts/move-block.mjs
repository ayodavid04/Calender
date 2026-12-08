// Moves one day's routine block to a new start time, e.g. to put the calls block first thing.
//   node C:/dev/planner/scripts/move-block.mjs <YYYY-MM-DD> "<block title starts with>" <HH:MM> [current HH:MM]
// Pass the current HH:MM when two blocks share a title that day.
// Only that day's copy moves; the routine itself keeps its usual time.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(
  readFileSync(join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const [day, block, to, at] = process.argv.slice(2);
if (!day || !block || !/^\d\d:\d\d$/.test(to ?? "")) {
  console.error('usage: node move-block.mjs <YYYY-MM-DD> "<block title starts with>" <HH:MM> [current HH:MM]');
  process.exit(1);
}

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id, data } = rows[0];

const matches = data.tasks.filter((t) => t.routineId && t.day === day && t.title.toLowerCase().startsWith(block.toLowerCase()) && (!at || t.time === at));
if (matches.length !== 1) {
  console.error(`expected one "${block}" block on ${day}, found ${matches.length}: ${matches.map((t) => t.time).join(", ")}`);
  process.exit(2);
}
const task = matches[0];
const from = task.time;
task.time = to;
task.updatedAt = new Date().toISOString();

const { error: e2 } = await db.from("app_state").update({ data, updated_at: task.updatedAt }).eq("user_id", user_id);
if (e2) throw e2;
console.log(`moved ${task.title} on ${day} from ${from} to ${to}`);
