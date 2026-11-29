"use client";

import { useSyncExternalStore } from "react";
import { api, cloudEnabled, saveLogin, savedToken, savedUser, SignedOut, type User } from "./api";
import { merge, sameState } from "./merge";
import { getState, replaceState, resetLocal, setLocalChangeHandler } from "./store";
import type { AppState, Client, Project, Task } from "./types";

export { cloudEnabled } from "./api";

/**
 * Keeps this device's copy in step with the planner API on Cloudflare so the phone and laptop share everything.
 *
 * The planner is stored one item per row (each task, client and project, each delete, and one row for lists,
 * folders, routines and settings). This device remembers the stamp of every item it last sent or received and
 * the last change number it saw. A sync sends only the items whose stamp moved and gets back only rows newer
 * than that number, so ticking a task sends one task and fetches nothing else. Nothing downloads the whole
 * planner except a device's very first sync.
 *
 * (Until Nov 2026 every change and every return to the window downloaded the whole ~700 KB document, and a
 * live feed pushed it to every open device on each save. That used up Supabase's free bandwidth twice.)
 */

export type SyncStatus = "local" | "starting" | "signed-out" | "syncing" | "synced" | "offline";

export interface Session {
  user: User;
}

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

/* ---------- what this device has already shared ---------- */

const BOOK_KEY = "planner:sync:v2";

interface Book {
  user: string | null;
  /** The last change number seen from the server. */
  seq: number;
  /** "kind:id" -> the stamp last sent or received. An item whose stamp differs has changed here. */
  synced: Record<string, string>;
}

let book: Book = { user: null, seq: 0, synced: {} };

function loadBook() {
  try {
    const raw = localStorage.getItem(BOOK_KEY);
    if (raw) book = JSON.parse(raw) as Book;
  } catch {
    // start fresh: the first sync sends everything and the server keeps the newest of each item
  }
}

function saveBook() {
  try {
    localStorage.setItem(BOOK_KEY, JSON.stringify(book));
  } catch {
    // storage full: the next sync just resends a little more
  }
}

type Kind = "task" | "client" | "project" | "deleted" | "meta";
interface Change {
  kind: Kind;
  id: string;
  stamp: string;
  data: unknown;
}
interface Meta {
  lists: AppState["lists"];
  folders: AppState["folders"];
  routines: AppState["routines"];
  settings: AppState["settings"];
}

const NO_STAMP = "1970-01-01T00:00:00.000Z";
const stampOf = (x: { updatedAt?: string; createdAt: string }) => x.updatedAt ?? x.createdAt;

/** Every item whose stamp has moved since this device last sent or received it. */
function changesIn(s: AppState): Change[] {
  const out: Change[] = [];
  const add = (kind: Kind, id: string, stamp: string, data: unknown) => {
    if (book.synced[`${kind}:${id}`] !== stamp) out.push({ kind, id, stamp, data });
  };
  for (const t of s.tasks) add("task", t.id, stampOf(t), t);
  for (const c of s.clients ?? []) add("client", c.id, stampOf(c), c);
  for (const p of s.projects ?? []) add("project", p.id, stampOf(p), p);
  for (const [id, at] of Object.entries(s.deleted ?? {})) add("deleted", id, at, at);
  const meta: Meta = { lists: s.lists, folders: s.folders, routines: s.routines ?? [], settings: s.settings };
  add("meta", "meta", s.metaUpdatedAt ?? NO_STAMP, meta);
  return out;
}

interface Pulled {
  kind: Kind;
  id: string;
  stamp: string;
  data: unknown;
}

/** Folds rows from the server into this device's copy (the newest of each item wins, as before). */
function apply(rows: Pulled[]) {
  if (!rows.length) return;
  const local = getState();
  const remote: AppState = {
    tasks: [],
    clients: [],
    projects: [],
    deleted: {},
    lists: local.lists,
    folders: local.folders,
    routines: local.routines,
    settings: local.settings,
    metaUpdatedAt: "",
  };
  for (const r of rows) {
    if (r.kind === "task") remote.tasks.push(r.data as Task);
    else if (r.kind === "client") remote.clients!.push(r.data as Client);
    else if (r.kind === "project") remote.projects!.push(r.data as Project);
    else if (r.kind === "deleted") remote.deleted![r.id] = r.data as string;
    else if (r.kind === "meta") {
      const m = r.data as Meta;
      Object.assign(remote, { lists: m.lists, folders: m.folders, routines: m.routines, settings: m.settings, metaUpdatedAt: r.stamp });
    }
    book.synced[`${r.kind}:${r.id}`] = r.stamp;
  }
  const merged = merge(local, remote);
  if (!sameState(merged, local)) replaceState(merged);
}

/* ---------- the sync loop ---------- */

let userId: string | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let running: Promise<void> | null = null;
let again = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;
let lastRun = 0;
const BATCH = 250;

interface SyncReply {
  seq: number;
  more: boolean;
  rows: Pulled[];
}

async function syncNow(): Promise<void> {
  if (!cloudEnabled || !userId) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      lastRun = Date.now();
      set({ status: "syncing" });
      try {
        const pending = changesIn(getState());
        for (;;) {
          const batch = pending.splice(0, BATCH);
          const reply = await api<SyncReply>("/sync", { method: "POST", body: JSON.stringify({ since: book.seq, changes: batch }) });
          for (const c of batch) book.synced[`${c.kind}:${c.id}`] = c.stamp;
          apply(reply.rows);
          book.seq = reply.seq;
          saveBook();
          if (!pending.length && !reply.more) break;
        }
        // Rows just pulled may have lost to newer copies here; those go up on the next run.
        if (changesIn(getState()).length) again = true;
        retries = 0;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        set({ status: "synced", lastSynced: Date.now() });
      } catch (e) {
        if (e instanceof SignedOut) {
          signedOut();
          return;
        }
        set({ status: "offline" });
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(syncNow, Math.min(60000, 5000 * 2 ** retries++));
        return;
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

// Coming back to the app asks "anything new?" (a few bytes) at most every 10 seconds.
const onWake = () => {
  if (document.visibilityState === "visible" && Date.now() - lastRun > 10000) void syncNow();
};

function start(id: string) {
  if (userId === id) return;
  stop();
  loadBook();
  // A different account (or the first sync on this backend): start the bookkeeping over. This device then
  // sends everything it has once, and the server keeps the newest copy of each item.
  if (book.user !== id) book = { user: id, seq: 0, synced: {} };
  saveBook();
  userId = id;
  setLocalChangeHandler(schedulePush);
  window.addEventListener("online", onWake);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  // Other devices' changes show up within 30 seconds while the app is on screen.
  tickTimer = setInterval(() => document.visibilityState === "visible" && void syncNow(), 30000);
  void syncNow();
}

function stop() {
  userId = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  retries = 0;
  setLocalChangeHandler(null);
  window.removeEventListener("online", onWake);
  window.removeEventListener("focus", onWake);
  document.removeEventListener("visibilitychange", onWake);
}

/** The token stopped working: show the sign-in screen but keep everything on this device. */
function signedOut() {
  stop();
  saveLogin(null, null);
  set({ session: null, status: "signed-out" });
}

let initialised = false;

/** Call once when the app loads. */
export function initSync() {
  if (initialised || !cloudEnabled) return;
  initialised = true;
  const user = savedUser();
  if (savedToken() && user) {
    set({ session: { user }, status: "syncing" });
    start(user.id);
  } else set({ status: "signed-out" });
}

async function login(path: string, email: string, password: string): Promise<string | null> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    const body = (await res.json().catch(() => ({}))) as { token?: string; user?: User; error?: string };
    if (!res.ok || !body.token || !body.user) return body.error ?? "Couldn't sign in.";
    saveLogin(body.token, body.user);
    set({ session: { user: body.user }, status: "syncing" });
    start(body.user.id);
    return null;
  } catch {
    return "Couldn't reach the planner. Check the connection.";
  }
}

export async function signIn(email: string, password: string) {
  return login("/api/auth/login", email, password);
}

export async function signUp(email: string, password: string) {
  const error = await login("/api/auth/signup", email, password);
  return { error, needsConfirm: false };
}

export async function signOut() {
  stop();
  const token = savedToken();
  if (token) void fetch("/api/auth/logout", { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
  saveLogin(null, null);
  try {
    localStorage.removeItem(BOOK_KEY);
  } catch {
    // ignore
  }
  book = { user: null, seq: 0, synced: {} };
  resetLocal();
  set({ session: null, status: "signed-out" });
}

export async function accessToken(): Promise<string | null> {
  return savedToken();
}

export async function savePushSubscription(sub: PushSubscription) {
  if (!userId) throw new Error("Not signed in");
  const json = sub.toJSON();
  await api("/push/subscribe", { method: "POST", body: JSON.stringify({ endpoint: json.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth }) });
}
