import { addDays, fmtDayLong } from "./dates";
import type { AppState, Task, ViewId } from "./types";

export interface Group {
  key: string;
  label: string;
  tasks: Task[];
  tone?: "danger";
}

const isOpen = (t: Task) => t.status === "todo";

/** The day a task belongs to in lists: its planned day, or failing that its deadline. */
export const dayOf = (t: Task) => t.day ?? t.deadline;

export function isOverdue(t: Task, today: string) {
  return isOpen(t) && ((t.day !== null && t.day < today) || (t.deadline !== null && t.deadline < today));
}

function sortTasks(tasks: Task[]) {
  return [...tasks].sort((a, b) => {
    const da = dayOf(a) ?? "9999";
    const db = dayOf(b) ?? "9999";
    if (da !== db) return da < db ? -1 : 1;
    if (a.time && b.time && a.time !== b.time) return a.time < b.time ? -1 : 1;
    if (!!a.time !== !!b.time) return a.time ? -1 : 1;
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.createdAt < b.createdAt ? -1 : 1;
  });
}

function byDate(tasks: Task[], today: string): Group[] {
  const tomorrow = addDays(today, 1);
  const week = addDays(today, 6);
  const buckets: Record<string, Task[]> = { overdue: [], today: [], tomorrow: [], week: [], later: [], none: [] };
  for (const t of tasks) {
    const d = dayOf(t);
    if (isOverdue(t, today)) buckets.overdue.push(t);
    else if (d === null) buckets.none.push(t);
    else if (d === today || t.deadline === today) buckets.today.push(t);
    else if (d === tomorrow) buckets.tomorrow.push(t);
    else if (d <= week) buckets.week.push(t);
    else buckets.later.push(t);
  }
  const groups: Group[] = [
    { key: "overdue", label: "Overdue", tasks: buckets.overdue, tone: "danger" },
    { key: "today", label: "Today", tasks: buckets.today },
    { key: "tomorrow", label: "Tomorrow", tasks: buckets.tomorrow },
    { key: "week", label: "Next 7 days", tasks: buckets.week },
    { key: "later", label: "Later", tasks: buckets.later },
    { key: "none", label: "No date", tasks: buckets.none },
  ];
  return groups.filter((g) => g.tasks.length).map((g) => ({ ...g, tasks: sortTasks(g.tasks) }));
}

export function viewTitle(view: ViewId, state: AppState): string {
  switch (view) {
    case "today": return "Today";
    case "tomorrow": return "Tomorrow";
    case "next7": return "Next 7 Days";
    case "events": return "Events";
    case "overdue": return "Overdue";
    case "inbox": return "Inbox";
    case "closed": return "Completed";
    default:
      if (view.startsWith("tag:")) return `#${view.slice(4)}`;
      return state.lists.find((l) => `list:${l.id}` === view)?.name ?? "List";
  }
}

export function buildGroups(view: ViewId, state: AppState, today: string): Group[] {
  const open = state.tasks.filter(isOpen);
  const overdue = open.filter((t) => isOverdue(t, today));
  const overdueGroup: Group[] = overdue.length
    ? [{ key: "overdue", label: "Overdue", tasks: sortTasks(overdue), tone: "danger" }]
    : [];

  switch (view) {
    case "today": {
      const tasks = open.filter((t) => !isOverdue(t, today) && (dayOf(t) === today || t.deadline === today));
      return [...overdueGroup, ...(tasks.length ? [{ key: "today", label: "Today", tasks: sortTasks(tasks) }] : [])];
    }
    case "tomorrow": {
      const tomorrow = addDays(today, 1);
      const tasks = open.filter((t) => !isOverdue(t, today) && (dayOf(t) === tomorrow || t.deadline === tomorrow));
      return tasks.length ? [{ key: "tomorrow", label: "Tomorrow", tasks: sortTasks(tasks) }] : [];
    }
    case "next7": {
      const days: Group[] = [];
      for (let i = 0; i < 7; i++) {
        const d = addDays(today, i);
        const tasks = open.filter((t) => !isOverdue(t, today) && dayOf(t) === d);
        if (tasks.length) days.push({ key: d, label: fmtDayLong(d), tasks: sortTasks(tasks) });
      }
      return [...overdueGroup, ...days];
    }
    case "events":
      // Appointments and other fixed one-offs, not the routine blocks.
      return byDate(open.filter((t) => t.kind === "fixed" && !t.routineId && dayOf(t) !== null), today);
    case "overdue":
      return overdueGroup;
    case "inbox":
      return byDate(open.filter((t) => t.listId === null), today);
    case "closed": {
      const closed = state.tasks
        .filter((t) => !isOpen(t))
        .sort((a, b) => ((a.closedAt ?? "") < (b.closedAt ?? "") ? 1 : -1));
      const done = closed.filter((t) => t.status === "done");
      const wont = closed.filter((t) => t.status === "wont");
      return [
        ...(done.length ? [{ key: "done", label: "Done", tasks: done }] : []),
        ...(wont.length ? [{ key: "wont", label: "Won't Do", tasks: wont }] : []),
      ];
    }
    default: {
      if (view.startsWith("tag:")) {
        const tag = view.slice(4);
        return byDate(open.filter((t) => t.tags.includes(tag)), today);
      }
      const listId = view.slice("list:".length);
      return byDate(open.filter((t) => t.listId === listId), today);
    }
  }
}

/** Every tag on an open task, with how many tasks carry it, most used first. */
export function tagCounts(state: AppState): [string, number][] {
  const counts = new Map<string, number>();
  for (const t of state.tasks) if (isOpen(t)) for (const tag of t.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

export function countFor(view: ViewId, state: AppState, today: string): number {
  if (view === "closed") return 0;
  return buildGroups(view, state, today).reduce((n, g) => n + g.tasks.length, 0);
}
