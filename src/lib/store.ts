"use client";

import { useSyncExternalStore } from "react";
import { replan, type ReplanResult, type Trigger } from "./replan";
import { DEFAULT_SETTINGS, type AppState, type Folder, type List, type Settings, type Task } from "./types";

// Always saved in this browser; when signed in, sync.ts also keeps it in Supabase.
const KEY = "planner:v1";
const EMPTY: AppState = { tasks: [], lists: [], folders: [], settings: DEFAULT_SETTINGS };

let state: AppState | null = null;
const listeners = new Set<() => void>();

export const uid = () => crypto.randomUUID();

function seed(): AppState {
  const business: Folder = { id: uid(), name: "Business", order: 0 };
  return {
    folders: [business],
    lists: [
      { id: uid(), name: "Travinyx", color: "#4f46e5", folderId: business.id, order: 0 },
      { id: uid(), name: "Personal", color: "#2f9e44", folderId: null, order: 1 },
      { id: uid(), name: "Trading", color: "#e8590c", folderId: null, order: 2 },
    ],
    tasks: [],
    settings: DEFAULT_SETTINGS,
  };
}

function read(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seed();
    const saved = JSON.parse(raw) as AppState;
    return { ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
  } catch {
    return seed();
  }
}

export function getState(): AppState {
  if (!state) state = read();
  return state;
}

/** Marks what changed so syncing can tell which copy of each thing is newest. */
function stampChanges(prev: AppState, next: AppState): AppState {
  const now = new Date().toISOString();
  const before = new Map(prev.tasks.map((t) => [t.id, t]));
  const tasks = next.tasks.map((t) => (before.get(t.id) === t ? t : { ...t, updatedAt: now }));
  const kept = new Set(next.tasks.map((t) => t.id));
  const deleted = { ...(next.deleted ?? {}) };
  for (const t of prev.tasks) if (!kept.has(t.id)) deleted[t.id] = now;
  const metaChanged = prev.lists !== next.lists || prev.folders !== next.folders || prev.settings !== next.settings;
  return { ...next, tasks, deleted, metaUpdatedAt: metaChanged ? now : next.metaUpdatedAt };
}

let onLocalChange: ((s: AppState) => void) | null = null;

/** sync.ts listens here to push local changes up. */
export function setLocalChangeHandler(fn: ((s: AppState) => void) | null) {
  onLocalChange = fn;
}

function commit(next: AppState, source: "local" | "remote" = "local") {
  if (source === "local") next = stampChanges(getState(), next);
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full or blocked: keep working in memory
  }
  listeners.forEach((l) => l());
  if (source === "local") onLocalChange?.(next);
}

/** Swap in data that came from the other device. Doesn't trigger another upload. */
export function replaceState(next: AppState) {
  commit({ ...next, settings: { ...DEFAULT_SETTINGS, ...next.settings } }, "remote");
}

/** Wipe this browser's copy (used when signing out). */
export function resetLocal() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
  state = seed();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      state = read();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getState, () => EMPTY);
}

export function newTask(partial: Partial<Task> = {}): Task {
  return {
    id: uid(),
    title: "",
    notes: "",
    listId: null,
    tags: [],
    priority: 0,
    day: null,
    time: null,
    duration: 30,
    deadline: null,
    kind: "flexible",
    status: "todo",
    createdAt: new Date().toISOString(),
    closedAt: null,
    ...partial,
  };
}

export function addTask(task: Task) {
  const s = getState();
  commit({ ...s, tasks: [...s.tasks, task] });
}

export function updateTask(id: string, patch: Partial<Task>) {
  const s = getState();
  commit({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
}

export function deleteTask(id: string) {
  const s = getState();
  commit({ ...s, tasks: s.tasks.filter((t) => t.id !== id) });
}

export function setStatus(id: string, status: Task["status"]) {
  updateTask(id, { status, closedAt: status === "todo" ? null : new Date().toISOString() });
}

export function toggleDone(id: string) {
  const t = getState().tasks.find((x) => x.id === id);
  if (t) setStatus(id, t.status === "done" ? "todo" : "done");
}

export function saveList(list: Omit<List, "id" | "order"> & { id?: string }): List {
  const s = getState();
  if (list.id) {
    const existing = s.lists.find((l) => l.id === list.id)!;
    const updated = { ...existing, ...list, id: existing.id };
    commit({ ...s, lists: s.lists.map((l) => (l.id === updated.id ? updated : l)) });
    return updated;
  }
  const created: List = { ...list, id: uid(), order: s.lists.length };
  commit({ ...s, lists: [...s.lists, created] });
  return created;
}

export function deleteList(id: string) {
  const s = getState();
  commit({
    ...s,
    lists: s.lists.filter((l) => l.id !== id),
    tasks: s.tasks.map((t) => (t.listId === id ? { ...t, listId: null } : t)),
  });
}

export function saveFolder(folder: { id?: string; name: string; collapsed?: boolean }): Folder {
  const s = getState();
  if (folder.id) {
    const existing = s.folders.find((f) => f.id === folder.id)!;
    const updated = { ...existing, ...folder, id: existing.id };
    commit({ ...s, folders: s.folders.map((f) => (f.id === updated.id ? updated : f)) });
    return updated;
  }
  const created: Folder = { name: folder.name, id: uid(), order: s.folders.length };
  commit({ ...s, folders: [...s.folders, created] });
  return created;
}

export function saveSettings(patch: Partial<Settings>) {
  const s = getState();
  commit({ ...s, settings: { ...s.settings, ...patch } });
}

/* ---------- Moving things automatically ---------- */

export interface Notice {
  id: number;
  result: ReplanResult;
  undo: () => void;
}

let notice: Notice | null = null;
const noticeListeners = new Set<() => void>();

function setNotice(n: Notice | null) {
  notice = n;
  noticeListeners.forEach((l) => l());
}

export function useNotice(): Notice | null {
  return useSyncExternalStore(
    (l) => {
      noticeListeners.add(l);
      return () => noticeListeners.delete(l);
    },
    () => notice,
    () => null,
  );
}

export const dismissNotice = () => setNotice(null);

function runReplan(trigger: Trigger): ReplanResult {
  const s = getState();
  const result = replan({ tasks: s.tasks, lists: s.lists, settings: s.settings, now: new Date(), trigger });
  if (!result.moves.length && !result.unplaced.length) return result;

  const touched = new Set([...result.moves.map((m) => m.taskId), ...result.unplaced.map((u) => u.taskId)]);
  const before = s.tasks.filter((t) => touched.has(t.id)).map((t) => ({ id: t.id, day: t.day, time: t.time, issue: t.issue ?? null }));
  const moved = new Map(result.moves.map((m) => [m.taskId, m]));
  const stuck = new Map(result.unplaced.map((u) => [u.taskId, u]));

  commit({
    ...s,
    tasks: s.tasks.map((t) => {
      const m = moved.get(t.id);
      if (m) return { ...t, day: m.to.day, time: m.to.time, issue: null };
      const u = stuck.get(t.id);
      if (u) return { ...t, issue: u.reason };
      return t;
    }),
  });

  setNotice({
    id: Date.now(),
    result,
    undo: () => {
      const now = getState();
      const old = new Map(before.map((b) => [b.id, b]));
      commit({ ...now, tasks: now.tasks.map((t) => (old.has(t.id) ? { ...t, ...old.get(t.id)! } : t)) });
      setNotice(null);
    },
  });
  return result;
}

/** Call after the user puts a task somewhere: flexible tasks underneath it get moved. */
export function placed(id: string) {
  const t = getState().tasks.find((x) => x.id === id);
  if (t?.issue) updateTask(id, { issue: null });
  return runReplan({ type: "clash", taskId: id });
}

/** "Didn't do it": move the task to the next free slot. */
export function moveLater(id: string) {
  return runReplan({ type: "missed", taskId: id });
}

export function deleteFolder(id: string) {
  const s = getState();
  commit({
    ...s,
    folders: s.folders.filter((f) => f.id !== id),
    lists: s.lists.map((l) => (l.folderId === id ? { ...l, folderId: null } : l)),
  });
}
