import type { SupabaseClient } from "@supabase/supabase-js";
import { sendToUser, serviceClient } from "../send";
import { previewOf, type Channel, type MetaMessage } from "./webhook";

// The planner's side of the DM inbox: files parsed messages into inbox_threads / inbox_messages, fills in
// who they're from, and pushes new ones to the phone. Parsing lives in webhook.ts so it can move elsewhere.

const GRAPH = "https://graph.facebook.com/v26.0";
const CHANNEL_NAMES: Record<Channel, string> = { ig: "Instagram", fb: "Messenger" };

let owner: string | null = null;

/** Whose inbox this is: INBOX_USER_ID if set, otherwise the planner's only account (sign-ups are off). */
async function ownerId(db: SupabaseClient): Promise<string | null> {
  if (process.env.INBOX_USER_ID) return process.env.INBOX_USER_ID;
  if (owner) return owner;
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 2 });
  if (error) throw error;
  if (data.users.length !== 1) {
    console.error("inbox: can't tell whose messages these are; set INBOX_USER_ID");
    return null;
  }
  owner = data.users[0].id;
  return owner;
}

/**
 * The sender's name from the Graph API, using the Page token. Instagram gives name and @username once
 * they've messaged; Messenger only gives names once Meta grants the app user-profile access. Never throws.
 */
export async function lookUpProfile(channel: Channel, contactId: string, token = process.env.META_PAGE_TOKEN): Promise<{ name: string | null; username: string | null }> {
  const none = { name: null, username: null };
  if (!token) return none;
  const fields = channel === "ig" ? "name,username" : "first_name,last_name,name";
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(contactId)}?fields=${fields}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return none;
    const p = (await res.json()) as { name?: string; first_name?: string; last_name?: string; username?: string };
    const name = p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || null;
    return { name, username: p.username || null };
  } catch {
    return none;
  }
}

interface Received {
  thread_id: string;
  inserted: boolean;
  name: string | null;
  username: string | null;
  client_id: string | null;
}

/** Stores each message once and pushes "New DM from ..." for new incoming ones. Logs and carries on past failures. */
export async function storeMessages(messages: MetaMessage[], db: SupabaseClient = serviceClient()) {
  const userId = await ownerId(db);
  if (!userId) return { stored: 0, pushed: 0 };

  let stored = 0;
  let pushed = 0;
  for (const m of messages) {
    try {
      const { data, error } = await db
        .rpc("inbox_receive", {
          p_user_id: userId,
          p_channel: m.channel,
          p_account_id: m.accountId,
          p_contact_id: m.contactId,
          p_mid: m.mid,
          p_direction: m.direction,
          p_text: m.text,
          p_attachments: m.attachments,
          p_sent_at: m.sentAt,
          p_preview: previewOf(m),
        })
        .single<Received>();
      if (error) throw error;
      if (!data.inserted) continue;
      stored++;

      let { name, username } = data;
      if (!name && !username) {
        ({ name, username } = await lookUpProfile(m.channel, m.contactId));
        if (name || username) {
          const { error: nameError } = await db.from("inbox_threads").update({ name, username }).eq("id", data.thread_id);
          if (nameError) console.error("inbox: couldn't save the name", nameError.message);
        }
      }

      if (m.direction === "in") {
        const who = name || (username ? `@${username}` : `someone on ${CHANNEL_NAMES[m.channel]}`);
        const r = await sendToUser(db, userId, {
          title: `New DM from ${who}`,
          body: previewOf(m).slice(0, 140),
          url: `/?dm=${data.thread_id}`,
          tag: `dm:${data.thread_id}`,
        });
        pushed += r.sent;
      }
    } catch (e) {
      console.error("inbox: couldn't store a message", m.channel, (e as Error).message);
    }
  }
  return { stored, pushed };
}
