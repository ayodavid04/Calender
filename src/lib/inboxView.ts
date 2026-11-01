import type { Client, List, Task } from "./types";

/** A row of inbox_threads: one person who has messaged Travinyx on Instagram or Facebook. */
export interface Thread {
  id: string;
  channel: "ig" | "fb";
  account_id: string;
  external_user_id: string;
  name: string | null;
  username: string | null;
  status: ThreadStatus;
  client_id: string | null;
  last_message_at: string;
  last_direction: "in" | "out";
  last_text: string | null;
}

export type ThreadStatus = "new" | "replied" | "lead" | "archived";

export interface Message {
  id: string;
  thread_id: string;
  mid: string;
  direction: "in" | "out";
  text: string | null;
  attachments: { type: string; url: string | null }[];
  sent_at: string;
}

export const CHANNEL_NAMES = { ig: "Instagram", fb: "Messenger" } as const;

export type ThreadFilter = "all" | "waiting" | "leads" | "archived";

export const FILTERS: { id: ThreadFilter; label: string }[] = [
  { id: "all", label: "All messages" },
  { id: "waiting", label: "Waiting for you" },
  { id: "leads", label: "Leads" },
  { id: "archived", label: "Archived" },
];

/** They wrote last, so it's on David to reply. */
export const isWaiting = (t: Thread) => t.status !== "archived" && t.last_direction === "in";

export function filterThreads(threads: Thread[], filter: ThreadFilter): Thread[] {
  const keep: Record<ThreadFilter, (t: Thread) => boolean> = {
    all: (t) => t.status !== "archived",
    waiting: isWaiting,
    leads: (t) => t.status === "lead",
    archived: (t) => t.status === "archived",
  };
  return threads.filter(keep[filter]).sort((a, b) => (a.last_message_at < b.last_message_at ? 1 : a.last_message_at > b.last_message_at ? -1 : 0));
}

/** Who it is: the client it's linked to, their name, their @, or just where it came from. */
export function threadName(t: Thread, clients: Client[] = []): string {
  const client = t.client_id ? clients.find((c) => c.id === t.client_id) : undefined;
  if (client) return client.business || client.name || "Unnamed";
  if (t.name) return t.name;
  if (t.username) return `@${t.username}`;
  return `${CHANNEL_NAMES[t.channel]} user`;
}

/**
 * Where to reply, as there's no sending from the planner yet. Instagram opens the chat with them when
 * their @ is known; Messenger opens the Page's inbox in Business Suite.
 */
export function replyLink(t: Thread): string {
  if (t.channel === "ig") return t.username ? `https://ig.me/m/${encodeURIComponent(t.username)}` : "https://www.instagram.com/direct/inbox/";
  const q = new URLSearchParams({ asset_id: t.account_id, selected_item_id: t.external_user_id, thread_type: "FB_MESSAGE" });
  return `https://business.facebook.com/latest/inbox/all?${q}`;
}

const travinyxList = (lists: List[]) => lists.find((l) => l.name.trim().toLowerCase() === "travinyx")?.id ?? null;

/** A normal planner task to get back to them, so it shows on Today and finds itself a free slot. */
export function followUpDraft(t: Thread, name: string, lists: List[], origin: string): Partial<Task> {
  return {
    title: `Reply to ${name} (${CHANNEL_NAMES[t.channel]})`,
    notes: `${t.last_text ? `They said: "${t.last_text}"\n\n` : ""}Messages: ${origin}/?dm=${t.id}\nReply: ${replyLink(t)}`,
    listId: travinyxList(lists),
    duration: 15,
    priority: 2,
  };
}

/** What "Make client" fills in: who they are and where they came from, as a lead. */
export function clientDraft(t: Thread, firstSaid: string | null, firstAt: string | null): Pick<Client, "name" | "business" | "notes" | "stage"> {
  const handle = t.username ? ` (@${t.username})` : "";
  const when = firstAt ? ` on ${new Date(firstAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "";
  const said = firstSaid ? `: "${firstSaid.slice(0, 300)}"` : "";
  return {
    name: t.name ?? (t.username ? `@${t.username}` : ""),
    business: "",
    notes: `Messaged on ${CHANNEL_NAMES[t.channel]}${handle}${when}${said}`,
    stage: "lead",
  };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:05" today, "Yesterday", "Tue" this week, "3 Oct" before that. */
export function fmtWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  if (days <= 0) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (days === 1) return "Yesterday";
  if (days < 7) return WEEKDAYS[d.getDay()];
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}
