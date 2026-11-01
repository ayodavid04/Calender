"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Message, Thread } from "./inboxView";
import { supabase, useSync } from "./sync";

/**
 * Instagram and Facebook DMs, read straight from Supabase (inbox_threads / inbox_messages) rather than the
 * synced planner document. The webhook writes them; this keeps the open app up to date as they arrive.
 */

export type InboxStatus = "off" | "loading" | "ready" | "error";

interface InboxState {
  status: InboxStatus;
  threads: Thread[];
}

const THREAD_COLUMNS = "id, channel, account_id, external_user_id, name, username, status, client_id, last_message_at, last_direction, last_text";
const MESSAGE_COLUMNS = "id, thread_id, mid, direction, text, attachments, sent_at";

let inbox: InboxState = { status: supabase ? "loading" : "off", threads: [] };
const listeners = new Set<() => void>();
const messageListeners = new Set<(m: Message) => void>();

function set(patch: Partial<InboxState>) {
  inbox = { ...inbox, ...patch };
  listeners.forEach((l) => l());
}

const putThread = (t: Thread) => set({ threads: [t, ...inbox.threads.filter((x) => x.id !== t.id)] });

let userId: string | null = null;
let channel: RealtimeChannel | null = null;

async function load() {
  if (!supabase || !userId) return;
  const { data, error } = await supabase.from("inbox_threads").select(THREAD_COLUMNS).order("last_message_at", { ascending: false }).limit(300);
  if (error) set({ status: inbox.threads.length ? "ready" : "error" });
  else set({ status: "ready", threads: data as Thread[] });
}

// A phone app in the background misses live updates, so read again whenever it comes back.
const onWake = () => {
  if (document.visibilityState === "visible") void load();
};

function start(id: string) {
  if (userId === id || !supabase) return;
  stop();
  userId = id;
  set({ status: "loading", threads: [] });
  channel = supabase
    .channel(`inbox:${id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "inbox_threads", filter: `user_id=eq.${id}` }, (payload) => {
      if (payload.eventType === "DELETE") set({ threads: inbox.threads.filter((t) => t.id !== (payload.old as { id?: string }).id) });
      else putThread(payload.new as Thread);
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "inbox_messages", filter: `user_id=eq.${id}` }, (payload) => {
      messageListeners.forEach((l) => l(payload.new as Message));
    })
    .subscribe();
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  void load();
}

function stop() {
  userId = null;
  if (channel) supabase?.removeChannel(channel);
  channel = null;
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
    if (!supabase) return;
    let live = true;
    const add = (incoming: Message[]) =>
      setState((s) => {
        const byId = new Map(s.messages.map((m) => [m.id, m]));
        for (const m of incoming) byId.set(m.id, m);
        return { status: "ready", messages: [...byId.values()].sort(byTime) };
      });
    const fetchAll = async () => {
      const { data, error } = await supabase!.from("inbox_messages").select(MESSAGE_COLUMNS).eq("thread_id", threadId).order("sent_at", { ascending: false }).limit(300);
      if (!live) return;
      if (error) setState((s) => ({ ...s, status: s.messages.length ? "ready" : "error" }));
      else add(data as Message[]);
    };
    const onNew = (m: Message) => m.thread_id === threadId && add([m]);
    const wake = () => document.visibilityState === "visible" && void fetchAll();
    messageListeners.add(onNew);
    document.addEventListener("visibilitychange", wake);
    void fetchAll();
    return () => {
      live = false;
      messageListeners.delete(onNew);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [threadId]);

  return state;
}

/** Change a conversation's status or linked client. Shows straight away; puts it back if saving fails. */
export async function updateThread(id: string, patch: Partial<Pick<Thread, "status" | "client_id">>): Promise<string | null> {
  if (!supabase) return "Messages need the online planner.";
  const before = inbox.threads.find((t) => t.id === id);
  if (before) putThread({ ...before, ...patch });
  const { error } = await supabase.from("inbox_threads").update(patch).eq("id", id);
  if (error) {
    if (before) putThread(before);
    return error.message;
  }
  return null;
}
