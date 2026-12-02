// Sends a push to every device David turned notifications on for, from outside the app
// (the trading paper log, the job list and the post batch use it).
// Goes through the app's /api/cron/notify on Vercel, which reads devices from the planner API on
// Cloudflare. It used to read them from Supabase, which broke whenever Supabase was blocked.
// Reads CRON_SECRET from .env.local; prints only counts.
//   node scripts/notify.mjs "Title" "Body" [url]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(
  readFileSync(join(root, ".env.local"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);

const [title, body = "", url = "/"] = process.argv.slice(2);
if (!title) {
  console.error('usage: node scripts/notify.mjs "Title" "Body" [url]');
  process.exit(1);
}

const origin = env.APP_ORIGIN ?? "https://davids-planner.vercel.app";
const res = await fetch(`${origin}/api/cron/notify`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-cron-secret": env.CRON_SECRET },
  body: JSON.stringify({ title, body, url, tag: `notify-${Date.now()}` }),
});
const out = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error("push failed", res.status, out.error ?? "");
  process.exit(1);
}
console.log(`pushed to ${out.sent} of ${out.devices} devices`);
