// Sends the small notes Claude and Codex share to the planner's Claude + Codex page. No AI involved, so no tokens.
// Runs by itself after every save in the notes folder (its git post-commit hook). By hand:
//   node C:/dev/planner/scripts/shared-notes.mjs          send them
//   node C:/dev/planner/scripts/shared-notes.mjs --dry    list what would go, send nothing
// Only files in shared/ and shared/daily/ are ever read. Opinions stay on the laptop.
import { readFileSync, readdirSync } from "node:fs";

const FOLDER = "C:/Users/ayoda/.claude/projects/C--dev/memory/shared";
const DAYS = 14;

const env = Object.fromEntries(
  readFileSync("C:/dev/planner/.env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const url = process.env.PLANNER_API_URL ?? env.PLANNER_API_URL;
const secret = process.env.PLANNER_SVC_SECRET ?? env.PLANNER_SVC_SECRET;

const subjects = readdirSync(FOLDER).filter((f) => /^[a-z0-9-]+\.md$/.test(f));
const daily = readdirSync(`${FOLDER}/daily`)
  .filter((f) => /^\d{4}-\d{2}-\d{2}-(claude|codex)\.md$/.test(f))
  .sort()
  .slice(-DAYS * 2)
  .map((f) => `daily/${f}`);
const files = [...subjects, ...daily].map((name) => ({ name, body: readFileSync(`${FOLDER}/${name}`, "utf8") }));

if (process.argv.includes("--dry")) {
  for (const f of files) console.log(`${String(f.body.length).padStart(6)}  ${f.name}`);
} else {
  const res = await fetch(`${url}/svc/shared-push`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-svc-secret": secret },
    body: JSON.stringify({ files }),
    signal: AbortSignal.timeout(20000),
  });
  const out = await res.json().catch(() => ({}));
  console.log(new Date().toISOString(), res.ok ? `sent ${out.files} files, ${out.changed} changed` : `FAILED ${res.status} ${out.error ?? ""}`);
  if (!res.ok) process.exitCode = 1;
}
