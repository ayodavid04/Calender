// Puts a planner copy and/or the notes cache into the Cloudflare planner API for the one account.
// The server keeps the newest copy of each item, so sending an older copy never overwrites newer work.
//   node scripts/restore-to-cloud.mjs --state <planner.json> [--notes .notes-sync/cache.json]
import { readFileSync } from "node:fs";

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
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };

const { user_id } = await svc("owner", {});
if (!user_id) throw new Error("No single account yet: sign up on the planner first");

const statePath = arg("state");
if (statePath) {
  const raw = JSON.parse(readFileSync(statePath, "utf8"));
  const s = raw.data ?? raw;
  const stamp = (x) => x.updatedAt ?? x.createdAt;
  const changes = [
    ...s.tasks.map((t) => ({ kind: "task", id: t.id, stamp: stamp(t), data: t })),
    ...(s.clients ?? []).map((c) => ({ kind: "client", id: c.id, stamp: stamp(c), data: c })),
    ...(s.projects ?? []).map((p) => ({ kind: "project", id: p.id, stamp: stamp(p), data: p })),
    ...Object.entries(s.deleted ?? {}).map(([id, at]) => ({ kind: "deleted", id, stamp: at, data: at })),
    { kind: "meta", id: "meta", stamp: s.metaUpdatedAt ?? "1970-01-01T00:00:00.000Z", data: { lists: s.lists, folders: s.folders, routines: s.routines ?? [], settings: s.settings } },
  ];
  for (let i = 0; i < changes.length; i += 250)
    await svc("sync", { user_id, since: Number.MAX_SAFE_INTEGER, changes: changes.slice(i, i + 250) });
  console.log(`planner: sent ${changes.length} items (newer copies on the server were kept)`);
}

const notesPath = arg("notes");
if (notesPath) {
  const cache = JSON.parse(readFileSync(notesPath, "utf8"));
  const have = new Set((await svc("notes", { user_id, since: null })).map((n) => n.id));
  let sent = 0;
  for (const n of cache.notes) {
    if (have.has(n.id)) continue;
    // Pictures stayed in Supabase storage; the note keeps its words and the picture links come back when that does.
    await svc("save-note", { user_id, note: n });
    sent++;
  }
  console.log(`notes: ${sent} added, ${have.size} were already there`);
}
