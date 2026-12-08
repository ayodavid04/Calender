// Builds files you can upload to ChatGPT (or any AI) so it can see the whole planner:
//   for-chatgpt/1-START-HERE.md     what the planner is, how it's built, the docs, the file tree
//   for-chatgpt/2-planner-code.md   every source file (no secrets, no node_modules, no build output)
//   for-chatgpt/3-planner-data.md   what's in the planner right now, readable (lists, projects, tasks, routines...)
//   for-chatgpt/4-planner-data.json the same data, raw
//   for-chatgpt/5-second-brain-brief.md + the v7 mockup HTML files (second brain, Travinyx dashboard), as-is
// Run: node scripts/export-for-chatgpt.mjs
// Read-only: it only pulls from the cloud planner, never writes to it. Output folder is gitignored.
import { readFileSync, writeFileSync, mkdirSync, statSync, copyFileSync } from "node:fs";
import { execSync } from "node:child_process";

const root = "C:/dev/planner";
const out = `${root}/for-chatgpt`;
mkdirSync(out, { recursive: true });

const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const secretValues = Object.entries(env).filter(([k, v]) => v.length >= 12 && /KEY|SECRET|TOKEN|PRIVATE/i.test(k)).map(([, v]) => v);
const scrub = (s) => secretValues.reduce((acc, v) => acc.split(v).join("<secret removed>"), s);

// ---------- code ----------
const skip = /(^|\/)(package-lock\.json|.*\.(png|jpe?g|ico|svg|webp|gif|woff2?|ttf|mp4|mp3|pdf|zip))$|^mockups\/|(^|\/)\.env/i;
const files = execSync("git ls-files", { cwd: root, encoding: "utf8" }).split("\n").filter((f) => f && !skip.test(f));
const lang = (f) => ({ ts: "ts", tsx: "tsx", mts: "ts", mjs: "js", js: "js", json: "json", css: "css", sql: "sql", md: "md", toml: "toml", html: "html", vbs: "vb" })[f.split(".").pop()] ?? "";

const docs = ["PLAN.md", "SETUP.md", "BLOCK-TASKS.md", "AGENTS.md"].filter((f) => files.includes(f));
const tree = files.map((f) => {
  let size = 0;
  try { size = statSync(`${root}/${f}`).size; } catch {}
  return `${f}  (${(size / 1024).toFixed(1)} KB)`;
}).join("\n");

const pkg = JSON.parse(readFileSync(`${root}/package.json`, "utf8"));

let start = `# David's Planner: read this first

You are being given the whole of David's personal planner app so you can understand it properly and help improve it.
There are four files:

1. **1-START-HERE.md** (this file): what the app is, how it's built, the build plan and setup docs, and the full file list.
2. **2-planner-code.md**: the source code of every file, each under its own heading with its path.
3. **3-planner-data.md**: what is in the planner right now (lists, clients, projects, tasks, routines, settings), written out readably.
4. **4-planner-data.json**: the same data raw, if you need exact fields.
5. **5-second-brain-brief.md** with **planner-v7-brain.html** and **planner-v7-travinyx.html**: the second brain and Travinyx dashboard mockups David wants improved, and what he asked for. Each HTML file is self-contained: open it in a browser, edit it, hand back the whole file.

Exported ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC. Secrets (API keys, tokens) have been removed.

## How it's built, in short

- Next.js ${pkg.dependencies?.next ?? ""} + React app (\`src/\`), used daily on iPhone (as an installed web app) and desktop.
- Data syncs item by item (tasks, clients, projects, plus one "meta" item holding lists, routines and settings) to a Cloudflare Worker + D1 database (\`cloud/src/index.ts\`). Newest version of each item wins; deletes stick (\`src/lib/sync.ts\`, \`src/lib/merge.ts\`).
- Scheduling brain: \`src/lib/replan.ts\` moves flexible tasks to the next good slot when things clash or get missed. Routines in \`src/lib/routines.ts\`.
- Laptop scripts in \`scripts/\` add and change things in the planner through the Worker's \`/svc/*\` routes.
- Older Supabase schema in \`supabase/\` (the app moved to Cloudflare); Netlify/Vercel functions for reminders and the Meta (Instagram/Messenger) DM inbox.

Dependencies: ${Object.keys(pkg.dependencies ?? {}).join(", ")}
Dev dependencies: ${Object.keys(pkg.devDependencies ?? {}).join(", ")}
Scripts: ${Object.entries(pkg.scripts ?? {}).map(([k, v]) => `\`${k}\` = ${v}`).join("; ")}

## Every file (${files.length})

\`\`\`
${tree}
\`\`\`
`;
for (const d of docs) start += `\n\n---\n\n# Doc: ${d}\n\n${readFileSync(`${root}/${d}`, "utf8")}\n`;
writeFileSync(`${out}/1-START-HERE.md`, scrub(start));

let code = `# David's Planner: all source code\n\n${files.length} files. Each file is under a heading with its path. Docs (PLAN.md etc.) are in 1-START-HERE.md.\n`;
for (const f of files) {
  if (docs.includes(f)) continue;
  let body;
  try { body = readFileSync(`${root}/${f}`, "utf8"); } catch { continue; }
  if (body.includes("\u0000")) continue; // binary
  code += `\n\n## ${f}\n\n\`\`\`\`${lang(f)}\n${body.replace(/\s+$/, "")}\n\`\`\`\`\n`;
}
writeFileSync(`${out}/2-planner-code.md`, scrub(code));

// ---------- data (read-only pull of everything) ----------
const svc = async (path, body) => {
  const r = await fetch(`${env.PLANNER_API_URL}/svc/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-svc-secret": env.PLANNER_SVC_SECRET }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const { user_id } = await svc("owner", {});
const rows = [];
for (let since = 0; ; ) {
  const page = await svc("sync", { user_id, since, changes: [] });
  rows.push(...page.rows);
  if (!page.more) break;
  since = page.seq;
}
const byKind = (k) => rows.filter((r) => r.kind === k).map((r) => r.data);
const meta = byKind("meta")[0] ?? {};
const settings = { ...(meta.settings ?? {}) };
for (const k of Object.keys(settings)) if (/key|secret|token|password/i.test(k)) settings[k] = "<removed>";
const data = { exportedAt: new Date().toISOString(), meta: { ...meta, settings }, clients: byKind("client"), projects: byKind("project"), tasks: byKind("task") };
writeFileSync(`${out}/4-planner-data.json`, scrub(JSON.stringify(data, null, 1)));

const lists = meta.lists ?? [];
const listName = Object.fromEntries(lists.map((l) => [l.id, l.name]));
const projName = Object.fromEntries(data.projects.map((p) => [p.id, p.name]));
const clientName = Object.fromEntries(data.clients.map((c) => [c.id, c.name]));
const oneLine = (s, n = 300) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const taskLine = (t) =>
  `- [${t.status ?? "todo"}] ${t.title}` +
  [t.day && ` | ${t.day}${t.start ? " " + t.start : ""}`, t.duration && ` | ${t.duration}min`, t.flexible === false || t.fixed ? " | fixed" : "",
   t.priority && t.priority !== "none" && ` | !${t.priority}`, t.tags?.length && ` | #${t.tags.join(" #")}`, t.routineId && " | routine"]
    .filter(Boolean).join("") +
  (t.notes ? `\n  notes: ${oneLine(t.notes)}` : "") +
  (t.subtasks?.length ? `\n  subtasks: ${t.subtasks.map((s) => `${s.done ? "[x]" : "[ ]"} ${s.title}`).join("; ")}` : "");

const tasks = data.tasks.slice().sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999") || (a.start ?? "").localeCompare(b.start ?? ""));
const count = (f) => tasks.filter(f).length;
let md = `# What's in David's planner right now\n\nExported ${data.exportedAt.slice(0, 16).replace("T", " ")} UTC.\n\n`;
md += `**Totals:** ${tasks.length} tasks (${count((t) => (t.status ?? "todo") === "todo")} to do, ${count((t) => t.status === "done")} done, ${count((t) => t.status === "wontdo")} won't do), ${data.projects.length} projects, ${data.clients.length} clients, ${lists.length} lists, ${(meta.routines ?? []).length} routines.\n\n`;
md += `Other things stored in the meta item: ${Object.keys(meta).join(", ")}.\n\n`;
md += `## Settings\n\n\`\`\`json\n${JSON.stringify(settings, null, 1)}\n\`\`\`\n\n`;
md += `## Lists\n\n${lists.map((l) => `- ${l.name}${l.hours ? " (custom hours)" : ""}: ${count((t) => t.listId === l.id && (t.status ?? "todo") === "todo")} open tasks`).join("\n")}\n\n`;
if (meta.routines?.length) md += `## Routines\n\n${meta.routines.map((r) => `- ${r.title ?? r.name}: ${oneLine(JSON.stringify({ ...r, id: undefined, title: undefined }), 250)}`).join("\n")}\n\n`;
md += `## Clients\n\n${data.clients.map((c) => `- **${c.name}**${c.notes ? ": " + oneLine(c.notes, 200) : ""}`).join("\n") || "(none)"}\n\n`;
md += `## Projects\n\n`;
for (const p of data.projects) {
  const pt = tasks.filter((t) => t.projectId === p.id);
  md += `### ${p.name}${p.clientId ? ` (client: ${clientName[p.clientId] ?? p.clientId})` : ""}\n\n`;
  const extra = { ...p };
  for (const k of ["id", "name", "clientId", "updatedAt", "createdAt"]) delete extra[k];
  md += `Details: ${oneLine(JSON.stringify(extra), 1500)}\n\n${pt.map(taskLine).join("\n") || "(no tasks)"}\n\n`;
}
md += `## Tasks not in a project, by list\n\n`;
const loose = tasks.filter((t) => !t.projectId);
for (const lid of [...new Set(loose.map((t) => t.listId ?? ""))]) {
  md += `### ${listName[lid] ?? (lid || "Inbox / no list")}\n\n${loose.filter((t) => (t.listId ?? "") === lid).map(taskLine).join("\n")}\n\n`;
}
writeFileSync(`${out}/3-planner-data.md`, scrub(md));

// ---------- mockups being worked on (copied as-is so they can be edited and handed back) ----------
copyFileSync(`${root}/mockups/SECOND-BRAIN-BRIEF.md`, `${out}/5-second-brain-brief.md`);
for (const m of ["planner-v7-brain.html", "planner-v7-travinyx.html"]) copyFileSync(`${root}/mockups/${m}`, `${out}/${m}`);

for (const f of ["1-START-HERE.md", "2-planner-code.md", "3-planner-data.md", "4-planner-data.json", "5-second-brain-brief.md", "planner-v7-brain.html", "planner-v7-travinyx.html"])
  console.log(`${f}  ${(statSync(`${out}/${f}`).size / 1024).toFixed(0)} KB`);
console.log(`folder: ${out}`);
