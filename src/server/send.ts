import webpush from "web-push";
import type { AppState } from "../lib/types";
import { cloudConfigured, svc } from "./cloud";
import { dueNotifications } from "./reminders";

let configured = false;
function configurePush() {
  if (configured) return;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error("Push keys missing (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.com", pub, priv);
  configured = true;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Sends to every device the user turned notifications on for. Drops devices that have gone. */
export async function sendToUser(userId: string, payload: PushPayload) {
  configurePush();
  const subs = await svc<{ endpoint: string; p256dh: string; auth: string }[]>("push-subs", { user_id: userId });
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 15 * 60, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await svc("push-sub-delete", { endpoint: s.endpoint });
      else console.error("push failed", status, (e as Error).message);
    }
  }
  return { devices: subs.length, sent };
}

/** Runs every minute (the Cloudflare worker's cron calls it): sends whatever reminders have come due. */
export async function runReminders(now = Date.now()) {
  if (!cloudConfigured()) return { skipped: "The planner API isn't connected yet" };
  // Only the tasks near today, never the whole planner: this runs every minute.
  const rows = await svc<{ user_id: string; data: AppState }[]>("slim", { days_back: 1, days_ahead: 1, countdown_ahead: 31 });

  let sent = 0;
  for (const row of rows) {
    const due = dueNotifications(row.data, now);
    if (!due.length) continue;
    // Claim each reminder before sending. A reminder already claimed (by an earlier or overlapping run) is skipped.
    const mine = new Set(await svc<string[]>("claim", { user_id: row.user_id, keys: due.map((d) => d.key) }));
    for (const d of due) {
      if (!mine.has(d.key)) continue;
      const r = await sendToUser(row.user_id, { title: d.title, body: d.body, url: d.url, tag: d.tag });
      sent += r.sent;
    }
  }
  return { users: rows.length, sent };
}
