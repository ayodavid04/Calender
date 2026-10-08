"use client";

import { useSyncExternalStore } from "react";
import { replan, type ReplanResult, type Trigger } from "./replan";
import { todayYmd } from "./dates";
import { routineCopiesToAdd, staleRoutineCopies } from "./routines";
import type { RoutineDraft } from "./icsImport";
import { DEFAULT_SETTINGS, type AppState, type Folder, type List, type Routine, type Settings, type Task } from "./types";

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
      { id: uid(), name: "Travinyx", color: "#2f5bd8", folderId: business.id, order: 0 },
      { id: uid(), name: "Personal", color: "#4f9a55", folderId: null, order: 1 },
      { id: uid(), name: "Trading", color: "#c4622d", folderId: null, order: 2 },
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
  const metaChanged =
    prev.lists !== next.lists || prev.folders !== next.folders || prev.settings !== next.settings || prev.routines !== next.routines;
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
  const result = replan({ tasks: s.tasks, lists: s.lists, settings: s.settings, routines: s.routines ?? [], now: new Date(), trigger });
  if (!result.moves.length && !result.unplaced.length) return result;

  const touched = new Set([...result.moves.map((m) => m.taskId), ...result.unplaced.map((u) => u.taskId)]);
  const before = s.tasks.filter((t) => touched.has(t.id)).map((t) => ({ id: t.id, day: t.day, time: t.time, issue: t.issue ?? null }));
  const moved = new Map(result.moves.map((m) => [m.taskId, m]));
  const stuck = new Map(result.unplaced.map((u) => [u.taskId, u]));

  commit({
    ...s,
    tasks: s.tasks.map((t) => {
      const m = moved.get(t.id);
      if (m) return { ...t, day: m.to.day, time: m.to.time, issue: null, ackAt: null };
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

/** The user tapped a constant reminder: stop nagging. */
export function acknowledge(id: string) {
  const t = getState().tasks.find((x) => x.id === id);
  if (t && !t.ackAt) updateTask(id, { ackAt: new Date().toISOString() });
}

export function toggleChecklistItem(taskId: string, itemId: string) {
  const t = getState().tasks.find((x) => x.id === taskId);
  if (!t?.checklist) return;
  updateTask(taskId, { checklist: t.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)) });
}

/** "Find a time for me": the app picks the slot. */
export function findTime(id: string) {
  return runReplan({ type: "place", taskId: id });
}

/* ---------- Several at once ---------- */

export function setStatusMany(ids: string[], status: Task["status"]) {
  const s = getState();
  const set = new Set(ids);
  const closedAt = status === "todo" ? null : new Date().toISOString();
  commit({ ...s, tasks: s.tasks.map((t) => (set.has(t.id) ? { ...t, status, closedAt } : t)) });
}

/** Deletes tasks. A routine's copy is marked Won't Do instead, or the routine would just put it back. */
export function deleteMany(ids: string[]) {
  const s = getState();
  const set = new Set(ids);
  const closedAt = new Date().toISOString();
  commit({
    ...s,
    tasks: s.tasks
      .filter((t) => !set.has(t.id) || t.routineId)
      .map((t) => (set.has(t.id) && t.routineId ? { ...t, status: "wont" as const, closedAt } : t)),
  });
}

/* ---------- Routines ---------- */

/** Tops up routine copies for the next two weeks and clears copies of paused or deleted routines. */
export function syncRoutines() {
  const s = getState();
  const now = new Date();
  const stale = new Set(staleRoutineCopies(s, now));
  const base = stale.size ? { ...s, tasks: s.tasks.filter((t) => !stale.has(t.id)) } : s;
  const added = routineCopiesToAdd(base, now);
  if (!stale.size && !added.length) return;
  commit({ ...base, tasks: [...base.tasks, ...added] });
}

export function saveRoutine(r: Omit<Routine, "id" | "createdAt"> & { id?: string }) {
  const s = getState();
  const today = todayYmd();
  const existing = r.id ? (s.routines ?? []).find((x) => x.id === r.id) : undefined;
  const routine: Routine = existing ? { ...existing, ...r, id: existing.id } : { ...r, id: uid(), createdAt: new Date().toISOString() };
  const routines = existing ? (s.routines ?? []).map((x) => (x.id === routine.id ? routine : x)) : [...(s.routines ?? []), routine];
  // Changing a routine replaces its upcoming copies; done ones stay for the streak.
  const tasks = existing ? s.tasks.filter((t) => !(t.routineId === routine.id && t.status === "todo" && (t.day ?? "") >= today)) : s.tasks;
  commit({ ...s, routines, tasks });
  syncRoutines();
  return routine;
}

/** Adds routines from a calendar file. Creates missing lists; skips ones already there (same name, days and time). */
export function importRoutines(drafts: RoutineDraft[]): { added: number; skipped: number } {
  const s = getState();
  const lists = [...s.lists];
  const listId = (name: string) => {
    let l = lists.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!l) {
      l = { id: uid(), name, color: NEW_LIST_COLORS[lists.length % NEW_LIST_COLORS.length], folderId: null, order: lists.length };
      lists.push(l);
    }
    return l.id;
  };
  const key = (r: { title: string; ideal: string | null; freq: Routine["freq"] }) => `${r.title}|${r.ideal}|${JSON.stringify(r.freq)}`;
  const have = new Set((s.routines ?? []).map(key));
  const now = new Date().toISOString();
  const fresh: Routine[] = [];
  let skipped = 0;
  for (const { listName, ...d } of drafts) {
    if (have.has(key(d))) {
      skipped++;
      continue;
    }
    have.add(key(d));
    fresh.push({ ...d, id: uid(), createdAt: now, listId: listId(listName) });
  }
  commit({ ...s, lists, routines: [...(s.routines ?? []), ...fresh] });
  syncRoutines();
  return { added: fresh.length, skipped };
}

const NEW_LIST_COLORS = ["#8a5cc2", "#2f8f7a", "#c98219", "#3a8fb7"];

export function deleteRoutine(id: string) {
  const s = getState();
  commit({ ...s, routines: (s.routines ?? []).filter((r) => r.id !== id) });
  syncRoutines();
}

export function deleteFolder(id: string) {
  const s = getState();
  commit({
    ...s,
    folders: s.folders.filter((f) => f.id !== id),
    lists: s.lists.map((l) => (l.folderId === id ? { ...l, folderId: null } : l)),
  });
}
