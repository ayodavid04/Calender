// Puts a report into the notes of one day's routine block, so David reads it in the planner.
//   node C:/dev/planner/scripts/attach-note.mjs <YYYY-MM-DD> "<block title starts with>" "<section label>" <file.txt|md> [HH:MM]
// Pass HH:MM when two blocks share a title that day (e.g. the 15:30 and 17:30 "Break + read the gold note").
// The section is replaced if it's already there (reruns don't stack up), other notes are kept.
// Markdown links [text](url) become "text: url" so the app shows them as tappable buttons.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(
  readFileSync(join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const [day, block, label, file, at] = process.argv.slice(2);
if (!day || !block || !label || !file) {
  console.error('usage: node attach-note.mjs <YYYY-MM-DD> "<block title starts with>" "<section label>" <file>');
  process.exit(1);
}
const body = readFileSync(file, "utf8")
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1: $2")
  .replace(/\*\*/g, "")
  .replace(/^#+\s*/gm, "")
  .replace(/`/g, "")
  .trim();

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id, data } = rows[0];

const routines = (data.routines ?? []).filter((r) => r.active && r.title.toLowerCase().startsWith(block.toLowerCase()));
const ids = new Set(routines.map((r) => r.id));
const routineAt = new Map(routines.map((r) => [r.id, r.ideal]));
const task = data.tasks.find((t) => ids.has(t.routineId) && t.day === day && (!at || routineAt.get(t.routineId) === at || t.time === at));
if (!task) {
  console.error(`no "${block}" block on ${day} (routines matched: ${routines.map((r) => r.title).join(", ") || "none"})`);
  process.exit(2);
}

const start = `=== ${label} ===`, end = `=== end ${label} ===`;
const section = `${start}\n${body}\n${end}`;
const notes = task.notes ?? "";
const re = new RegExp(`${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${end.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
task.notes = re.test(notes) ? notes.replace(re, section) : (notes.trim() ? `${notes.trim()}\n\n${section}` : section);
task.updatedAt = new Date().toISOString();

const { error: e2 } = await db.from("app_state").update({ data, updated_at: task.updatedAt }).eq("user_id", user_id);
if (e2) throw e2;
console.log(`attached "${label}" to ${task.title} on ${day} at ${task.time}`);
