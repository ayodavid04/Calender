import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import webpush from "web-push";
import type { AppState } from "../lib/types";
import { dueNotifications } from "./reminders";

/** Server-only: full access to the database, never sent to the browser. */
export function serviceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase isn't configured (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)");
  return createClient(url, key, { auth: { persistSession: false } });
}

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
export async function sendToUser(db: SupabaseClient, userId: string, payload: PushPayload) {
  configurePush();
  const { data: subs, error } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", userId);
  if (error) throw error;
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 15 * 60, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      else console.error("push failed", status, (e as Error).message);
    }
  }
  return { devices: subs?.length ?? 0, sent };
}

/** Runs every minute: sends whatever reminders have come due. */
export async function runReminders(now = Date.now()) {
  // Until Supabase is connected there's nothing to read, so do nothing rather than fail every minute.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { skipped: "Supabase isn't connected yet" };
  }
  const db = serviceClient();
  // Only the tasks near today, never the whole document: this runs every minute (see supabase/slim.sql).
  const { data: rows, error } = await db.rpc("planner_slim", { p_days_back: 1, p_days_ahead: 1, p_countdown_ahead: 31 });
  if (error) throw error;

  let sent = 0;
  for (const row of rows ?? []) {
    const due = dueNotifications(row.data as AppState, now);
    if (!due.length) continue;

    // Claim each reminder before sending. A reminder already claimed (by an earlier or overlapping run) is skipped.
    const { data: claimed, error: claimError } = await db
      .from("sent_notifications")
      .upsert(due.map((d) => ({ key: d.key, user_id: row.user_id })), { onConflict: "key", ignoreDuplicates: true })
      .select("key");
    if (claimError) throw claimError;
    const mine = new Set((claimed ?? []).map((c) => c.key as string));

    for (const d of due) {
      if (!mine.has(d.key)) continue;
      const r = await sendToUser(db, row.user_id, { title: d.title, body: d.body, url: d.url, tag: d.tag });
      sent += r.sent;
    }
  }

  await db.from("sent_notifications").delete().lt("sent_at", new Date(now - 7 * 86400000).toISOString());
  return { users: rows?.length ?? 0, sent };
}
