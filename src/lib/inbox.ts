"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Message, Thread } from "./inboxView";
import { api, cloudEnabled } from "./api";
import { useSync } from "./sync";

/**
 * Instagram and Facebook DMs, read from the planner API (inbox_threads / inbox_messages) rather than the
 * synced planner document. The webhook writes them; the open app asks for anything newer every 30 seconds.
 */

export type InboxStatus = "off" | "loading" | "ready" | "error";

interface InboxState {
  status: InboxStatus;
  threads: Thread[];
}

let inbox: InboxState = { status: cloudEnabled ? "loading" : "off", threads: [] };
const listeners = new Set<() => void>();
/** Told which conversations changed, so an open one fetches its new messages. */
const threadChanged = new Set<(ids: string[]) => void>();

function set(patch: Partial<InboxState>) {
  inbox = { ...inbox, ...patch };
  listeners.forEach((l) => l());
}

const putThread = (t: Thread) => set({ threads: [t, ...inbox.threads.filter((x) => x.id !== t.id)] });
const byLast = (a: Thread, b: Thread) => (a.last_message_at < b.last_message_at ? 1 : -1);

let userId: string | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
/** The newest updated_at seen: later checks only fetch conversations changed after it. */
let seen: string | null = null;

async function load() {
  if (!cloudEnabled || !userId) return;
  try {
    const rows = await api<(Thread & { updated_at: string })[]>(`/inbox/threads${seen ? `?since=${encodeURIComponent(seen)}` : ""}`);
    for (const r of rows) if (!seen || r.updated_at > seen) seen = r.updated_at;
    const byId = new Map(inbox.threads.map((t) => [t.id, t]));
    for (const r of rows) byId.set(r.id, r);
    set({ status: "ready", threads: [...byId.values()].sort(byLast) });
    if (rows.length) threadChanged.forEach((l) => l(rows.map((r) => r.id)));
  } catch {
    set({ status: inbox.threads.length ? "ready" : "error" });
  }
}

// A phone app in the background misses live updates, so read again whenever it comes back.
const onWake = () => {
  if (document.visibilityState === "visible") void load();
};

function start(id: string) {
  if (userId === id || !cloudEnabled) return;
  stop();
  userId = id;
  seen = null;
  set({ status: "loading", threads: [] });
  tickTimer = setInterval(() => document.visibilityState === "visible" && void load(), 30000);
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  void load();
}

function stop() {
  userId = null;
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  document.removeEventListener("visibilitychange", onWake);
  window.removeEventListener("focus", onWake);
}

/** Every conversation, newest first, kept current while the app is open. */
export function useInbox(): InboxState {
  const id = useSync().session?.user.id ?? null;
  useEffect(() => {
    if (id) start(id);
    else if (userId) stop();
  }, [id]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => inbox,
    () => inbox,
  );
}

const byTime = (a: Message, b: Message) => (a.sent_at < b.sent_at ? -1 : a.sent_at > b.sent_at ? 1 : 0);

/** One conversation's messages, oldest first, with new ones added as they arrive. */
export function useMessages(threadId: string): { status: Exclude<InboxStatus, "off">; messages: Message[] } {
  const [state, setState] = useState<{ status: Exclude<InboxStatus, "off">; messages: Message[] }>({ status: "loading", messages: [] });

  useEffect(() => {
    if (!cloudEnabled) return;
    let live = true;
    let newest: string | null = null;
    const add = (incoming: Message[]) =>
      setState((s) => {
        const byId = new Map(s.messages.map((m) => [m.id, m]));
        for (const m of incoming) byId.set(m.id, m);
        return { status: "ready", messages: [...byId.values()].sort(byTime) };
      });
    const fetchAll = async () => {
      try {
        const q = `?thread=${encodeURIComponent(threadId)}${newest ? `&since=${encodeURIComponent(newest)}` : ""}`;
        const rows = await api<(Message & { created_at: string })[]>(`/inbox/messages${q}`);
        if (!live) return;
        for (const m of rows) if (!newest || m.created_at > newest) newest = m.created_at;
        add(rows);
      } catch {
        if (live) setState((s) => ({ ...s, status: s.messages.length ? "ready" : "error" }));
      }
    };
    const onNew = (ids: string[]) => ids.includes(threadId) && void fetchAll();
    const wake = () => document.visibilityState === "visible" && void fetchAll();
    threadChanged.add(onNew);
    document.addEventListener("visibilitychange", wake);
    void fetchAll();
    return () => {
      live = false;
      threadChanged.delete(onNew);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [threadId]);

  return state;
}

/** Change a conversation's status or linked client. Shows straight away; puts it back if saving fails. */
export async function updateThread(id: string, patch: Partial<Pick<Thread, "status" | "client_id">>): Promise<string | null> {
  if (!cloudEnabled) return "Messages need the online planner.";
  const before = inbox.threads.find((t) => t.id === id);
  if (before) putThread({ ...before, ...patch });
  try {
    await api(`/inbox/threads/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
  } catch (e) {
    if (before) putThread(before);
    return (e as Error).message;
  }
  return null;
}
