import type { AppState } from "./types";

const KEEP_DELETES_MS = 30 * 24 * 60 * 60 * 1000;

type Stamped = { id: string; createdAt: string; updatedAt?: string };

const stamp = (t: Stamped) => t.updatedAt ?? t.createdAt;

/** The newest version of each item wins, and a delete wins over anything older than it. */
function mergeItems<T extends Stamped>(a: T[], b: T[], deleted: Record<string, string>): T[] {
  const items = new Map<string, T>();
  for (const t of [...a, ...b]) {
    const existing = items.get(t.id);
    if (!existing || stamp(t) > stamp(existing)) items.set(t.id, t);
  }
  for (const [id, t] of items) {
    if (deleted[id] && deleted[id] >= stamp(t)) items.delete(id);
  }
  return [...items.values()].sort((x, y) => (x.createdAt === y.createdAt ? (x.id < y.id ? -1 : 1) : x.createdAt < y.createdAt ? -1 : 1));
}

/**
 * Combines two copies of the data (e.g. phone and laptop) without losing either side's work.
 * Tasks, clients and projects: the newest version of each one wins, and a delete wins over anything older than it.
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

  const meta = (b.metaUpdatedAt ?? "") > (a.metaUpdatedAt ?? "") ? b : a;

  return {
    tasks: mergeItems(a.tasks, b.tasks, deleted),
    lists: meta.lists,
    folders: meta.folders,
    routines: meta.routines ?? [],
    // Kept item by item, so a copy from an older version of the app (which drops them) can't wipe them.
    clients: mergeItems(a.clients ?? [], b.clients ?? [], deleted),
    projects: mergeItems(a.projects ?? [], b.projects ?? [], deleted),
    settings: { ...a.settings, ...meta.settings },
    metaUpdatedAt: meta.metaUpdatedAt,
    deleted,
  };
}

/** True when two copies hold the same data (ignores order). */
export function sameState(a: AppState, b: AppState): boolean {
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((x, y) => (x.id < y.id ? -1 : 1));
  const norm = (s: AppState) =>
    JSON.stringify([
      byId(s.tasks),
      s.lists,
      s.folders,
      s.routines ?? [],
      s.settings,
      s.metaUpdatedAt ?? null,
      s.deleted ?? {},
      byId(s.clients ?? []),
      byId(s.projects ?? []),
    ]);
  return norm(a) === norm(b);
}
