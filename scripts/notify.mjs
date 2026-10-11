// Sends a push to every device David turned notifications on for, from outside the app
// (the trading paper log and the job list use it). Reads keys from .env.local; prints only counts.
//   node scripts/notify.mjs "Title" "Body" [url]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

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

webpush.setVapidDetails(env.VAPID_SUBJECT ?? "mailto:admin@example.com", env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: subs, error } = await db.from("push_subscriptions").select("endpoint, p256dh, auth");
if (error) throw error;

let sent = 0;
for (const s of subs ?? []) {
  try {
    await webpush.sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify({ title, body, url, tag: `notify-${Date.now()}` }),
      { TTL: 60 * 60, urgency: "high" },
    );
    sent++;
  } catch (e) {
    const status = e?.statusCode;
    if (status === 404 || status === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
    else console.error("push failed", status, e?.message);
  }
}
console.log(`pushed to ${sent} of ${subs?.length ?? 0} devices`);
