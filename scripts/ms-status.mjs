// Show (and with --apply, update) the Merseyside board in the Cloudflare planner.
//   node scripts/ms-status.mjs            list the MS cards and their status
//   node scripts/ms-status.mjs --apply    mark the cards in DONE as done and add the notes in NOTES
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const svc = async (path, body) => {
  const r = await fetch(`${env.PLANNER_API_URL}/svc/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-svc-secret": env.PLANNER_SVC_SECRET }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};

const apply = process.argv.includes("--apply");
const DONE = JSON.parse(process.env.MS_DONE ?? "{}"); // { "MS 0.1": "note text", ... }

const parts = await svc("parts", { with_tasks: true });
const proj = parts.projects.find((p) => /merseyside/i.test(p.name));
if (!proj) throw new Error("no Merseyside project");
const cards = parts.tasks.filter((t) => t.projectId === proj.id).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
console.log(`project: ${proj.name} (${proj.id}) folder=${proj.folder ?? "-"}  ${cards.length} cards`);
for (const t of cards) console.log(`  [${t.status}] ${t.title}${t.day ? "  day " + t.day : ""}`);

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/${new Date().toISOString().slice(0, 10)}-ms-cards-before.json`, JSON.stringify({ project: proj, cards }, null, 2));
  const now = new Date().toISOString();
  const changes = [];
  for (const [prefix, note] of Object.entries(DONE)) {
    const t = cards.find((c) => c.title.startsWith(prefix + " ") || c.title.startsWith(prefix + ":"));
    if (!t) { console.log(`  no card for ${prefix}`); continue; }
    const notes = t.notes ? `${t.notes}\n\n${note}` : note;
    changes.push({ kind: "task", id: t.id, stamp: now, data: { ...t, status: "done", doneAt: now, notes, updatedAt: now } });
  }
  if (process.env.MS_FOLDER) changes.push({ kind: "project", id: proj.id, stamp: now, data: { ...proj, folder: process.env.MS_FOLDER, updatedAt: now } });
  if (changes.length) await svc("sync", { user_id: parts.user_id, since: Number.MAX_SAFE_INTEGER, changes });
  console.log(`sent ${changes.length} change(s)`);
}
