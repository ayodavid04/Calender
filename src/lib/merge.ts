import type { AppState, Task } from "./types";

const KEEP_DELETES_MS = 30 * 24 * 60 * 60 * 1000;

const stamp = (t: Task) => t.updatedAt ?? t.createdAt;

/**
 * Combines two copies of the data (e.g. phone and laptop) without losing either side's work.
 * Tasks: the newest version of each task wins, and a delete wins over anything older than it.
 * Lists, folders and settings: whichever copy changed them most recently wins.
 */
export function merge(a: AppState, b: AppState, now = Date.now()): AppState {
  const deleted: Record<string, string> = {};
  for (const src of [a.deleted ?? {}, b.deleted ?? {}]) {
    for (const [id, at] of Object.entries(src)) {
      if (now - Date.parse(at) > KEEP_DELETES_MS) continue;
      if (!deleted[id] || at > deleted[id]) deleted[id] = at;
    }
  }

  const tasks = new Map<string, Task>();
  for (const t of [...a.tasks, ...b.tasks]) {
    const existing = tasks.get(t.id);
    if (!existing || stamp(t) > stamp(existing)) tasks.set(t.id, t);
  }
  for (const [id, t] of tasks) {
    if (deleted[id] && deleted[id] >= stamp(t)) tasks.delete(id);
  }

  const meta = (b.metaUpdatedAt ?? "") > (a.metaUpdatedAt ?? "") ? b : a;

  return {
    tasks: [...tasks.values()].sort((x, y) => (x.createdAt === y.createdAt ? (x.id < y.id ? -1 : 1) : x.createdAt < y.createdAt ? -1 : 1)),
    lists: meta.lists,
    folders: meta.folders,
    routines: meta.routines ?? [],
    settings: { ...a.settings, ...meta.settings },
    metaUpdatedAt: meta.metaUpdatedAt,
    deleted,
  };
}

/** True when two copies hold the same data (ignores task order). */
export function sameState(a: AppState, b: AppState): boolean {
  const norm = (s: AppState) =>
    JSON.stringify([
      [...s.tasks].sort((x, y) => (x.id < y.id ? -1 : 1)),
      s.lists,
      s.folders,
      s.routines ?? [],
      s.settings,
      s.metaUpdatedAt ?? null,
      s.deleted ?? {},
    ]);
  return norm(a) === norm(b);
}
