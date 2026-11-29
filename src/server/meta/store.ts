import { svc } from "../cloud";
import { sendToUser } from "../send";
import { previewOf, type Channel, type MetaMessage } from "./webhook";

// The planner's side of the DM inbox: files parsed messages into inbox_threads / inbox_messages, fills in
// who they're from, and pushes new ones to the phone. Parsing lives in webhook.ts so it can move elsewhere.

const GRAPH = "https://graph.facebook.com/v26.0";
const CHANNEL_NAMES: Record<Channel, string> = { ig: "Instagram", fb: "Messenger" };

let owner: string | null = null;

/** The few things the inbox needs from the database. The default goes to the planner API; tests pass a fake. */
export interface InboxDb {
  /** Whose inbox this is when INBOX_USER_ID isn't set: the planner's only account. */
  onlyUser(): Promise<string | null>;
  receive(args: Record<string, unknown>): Promise<Received>;
  setName(threadId: string, name: string | null, username: string | null): Promise<void>;
}

export const apiInbox: InboxDb = {
  onlyUser: async () => (await svc<{ user_id: string | null }>("owner")).user_id,
  receive: (args) => svc<Received>("inbox-receive", args),
  setName: async (id, name, username) => void (await svc("thread-name", { id, name, username })),
};

async function ownerId(db: InboxDb): Promise<string | null> {
  if (process.env.INBOX_USER_ID) return process.env.INBOX_USER_ID;
  if (owner) return owner;
  owner = await db.onlyUser();
  if (!owner) console.error("inbox: can't tell whose messages these are; set INBOX_USER_ID");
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
export async function storeMessages(messages: MetaMessage[], db: InboxDb = apiInbox) {
  const userId = await ownerId(db);
  if (!userId) return { stored: 0, pushed: 0 };

  let stored = 0;
  let pushed = 0;
  for (const m of messages) {
    try {
      const data = await db.receive({
        user_id: userId,
        channel: m.channel,
        account_id: m.accountId,
        contact_id: m.contactId,
        mid: m.mid,
        direction: m.direction,
        text: m.text,
        attachments: m.attachments,
        sent_at: m.sentAt,
        preview: previewOf(m),
      });
      if (!data.inserted) continue;
      stored++;

      let { name, username } = data;
      if (!name && !username) {
        ({ name, username } = await lookUpProfile(m.channel, m.contactId));
        if (name || username) {
          await db.setName(data.thread_id, name, username).catch((e: Error) => console.error("inbox: couldn't save the name", e.message));
        }
      }

      if (m.direction === "in") {
        const who = name || (username ? `@${username}` : `someone on ${CHANNEL_NAMES[m.channel]}`);
        const r = await sendToUser(userId, {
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
