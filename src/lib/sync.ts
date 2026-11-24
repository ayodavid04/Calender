"use client";

import { createClient, type RealtimeChannel, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { merge, sameState } from "./merge";
import { getState, replaceState, resetLocal, setLocalChangeHandler } from "./store";
import type { AppState } from "./types";

/**
 * Keeps this device's copy in step with Supabase so the phone and laptop share everything.
 * Without Supabase keys the app just runs on this device's storage ("local" mode).
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const cloudEnabled = !!(url && anonKey);
export const supabase: SupabaseClient | null = cloudEnabled ? createClient(url!, anonKey!) : null;

export type SyncStatus = "local" | "starting" | "signed-out" | "syncing" | "synced" | "offline";

interface SyncState {
  status: SyncStatus;
  session: Session | null;
  /** When this device last finished a sync with no error (epoch ms). */
  lastSynced: number | null;
}

let sync: SyncState = { status: cloudEnabled ? "starting" : "local", session: null, lastSynced: null };
const listeners = new Set<() => void>();

function set(patch: Partial<SyncState>) {
  sync = { ...sync, ...patch };
  listeners.forEach((l) => l());
}

export function useSync(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sync,
    () => sync,
  );
}

let userId: string | null = null;
let channel: RealtimeChannel | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
let again = false;
// A failed sync tries again by itself: after 5s, 10s, 20s, then every minute, until one works.
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;

async function upload(data: AppState) {
  if (!supabase || !userId) return;
  const { error } = await supabase
    .from("app_state")
    .upsert({ user_id: userId, data, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/** Fetch the online copy, merge it with this one, and upload if this device had anything new. */
async function syncNow(): Promise<void> {
  if (!supabase || !userId) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      set({ status: "syncing" });
      try {
        const { data, error } = await supabase.from("app_state").select("data").eq("user_id", userId).maybeSingle();
        if (error) throw error;
        const remote = (data?.data ?? null) as AppState | null;
        const local = getState();
        const merged = remote ? merge(local, remote) : local;
        if (!sameState(merged, local)) replaceState(merged);
        if (!remote || !sameState(merged, remote)) await upload(merged);
        retries = 0;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        set({ status: "synced", lastSynced: Date.now() });
      } catch {
        set({ status: "offline" });
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(syncNow, Math.min(60000, 5000 * 2 ** retries++));
      }
    } while (again);
  })();
  try {
    await running;
  } finally {
    running = null;
  }
}

function schedulePush() {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(syncNow, 700);
}

const onWake = () => {
  if (document.visibilityState === "visible") syncNow();
};

function start(id: string) {
  if (userId === id) return;
  stop();
  userId = id;
  setLocalChangeHandler(schedulePush);
  window.addEventListener("online", onWake);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);

  channel = supabase!
    .channel(`app_state:${id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "app_state", filter: `user_id=eq.${id}` }, (payload) => {
      const remote = (payload.new as { data?: AppState })?.data;
      if (!remote) return;
      const local = getState();
      const merged = merge(local, remote);
      if (!sameState(merged, local)) replaceState(merged);
      if (!sameState(merged, remote)) schedulePush();
    })
    .subscribe();

  syncNow();
}

function stop() {
  userId = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retries = 0;
  setLocalChangeHandler(null);
  window.removeEventListener("online", onWake);
  window.removeEventListener("focus", onWake);
  document.removeEventListener("visibilitychange", onWake);
  if (channel) supabase?.removeChannel(channel);
  channel = null;
}

let initialised = false;

/** Call once when the app loads. */
export function initSync() {
  if (initialised || !supabase) return;
  initialised = true;
  supabase.auth.getSession().then(({ data }) => {
    set({ session: data.session, status: data.session ? "syncing" : "signed-out" });
    if (data.session) start(data.session.user.id);
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    set({ session });
    if (session) start(session.user.id);
    else {
      stop();
      set({ status: "signed-out" });
    }
  });
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase!.auth.signInWithPassword({ email, password });
  return error?.message ?? null;
}

export async function signUp(email: string, password: string) {
  const { data, error } = await supabase!.auth.signUp({ email, password });
  if (error) return { error: error.message, needsConfirm: false };
  return { error: null, needsConfirm: !data.session };
}

export async function signOut() {
  stop();
  await supabase?.auth.signOut();
  resetLocal();
}

export async function accessToken(): Promise<string | null> {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  return data.session?.access_token ?? null;
}

export async function savePushSubscription(sub: PushSubscription) {
  if (!supabase || !userId) throw new Error("Not signed in");
  const json = sub.toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert({
    endpoint: json.endpoint,
    user_id: userId,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
  });
  if (error) throw error;
}
