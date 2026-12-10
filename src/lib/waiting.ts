import { addDays, ymd } from "./dates";
import type { AppState, Task, Waiting } from "./types";

/**
 * Waiting: a task that can't move until someone else does something, another task is done, or you say yes.
 * Waiting tasks stay off the calendar, out of Priorities, Overdue and the next steps, and auto-move leaves them alone.
 * Pure helpers here; store.ts does the saving.
 */

export const isWaiting = (t: Task): boolean => t.status === "todo" && !!t.waiting;

/** Whole days between two moments, by the calendar (yesterday 11pm to today 1am is 1 day). */
export function daysBetween(fromIso: string, today: string): number {
  const a = new Date(`${ymd(new Date(fromIso))}T12:00:00`).getTime();
  const b = new Date(`${today}T12:00:00`).getTime();
  return Math.max(0, Math.round((b - a) / 86400000));
}

/** "today", "1 day", "41 days". */
export function waitedText(w: Waiting, today: string): string {
  const d = daysBetween(w.since, today);
  return d === 0 ? "since today" : `${d} day${d === 1 ? "" : "s"}`;
}

/** The day a "Chase X" to-do should land, or null if it's never chased. */
export function chaseDay(w: Waiting): string | null {
  if (w.on !== "person" || !w.who?.trim() || w.chaseDays == null) return null;
  return addDays(ymd(new Date(w.chasedAt ?? w.since)), w.chaseDays);
}

/** "Nestor" -> "nestor", so "nestor" and "Nestor " are one person. */
export const personKey = (who: string) => who.trim().toLowerCase();

/** The chase to-do's id is the same on every device, so two devices making it at once make one task. */
export const chaseId = (who: string, day: string) => `chase:${personKey(who).replace(/[^a-z0-9]+/g, "-")}:${day}`;

export interface PersonGroup {
  who: string;
  tasks: Task[];
  /** Days since the longest wait started. */
  days: number;
  /** The oldest wait, for the "41 days" label. */
  oldest: Waiting;
}

export interface WaitingGroups {
  /** Things that need your yes, oldest first. */
  yes: Task[];
  /** Waiting on people, the longest wait first. */
  people: PersonGroup[];
  /** Waiting on another task: the task and what it waits for. */
  onTasks: { task: Task; blocker: Task | undefined }[];
}

export function waitingGroups(state: AppState, today: string): WaitingGroups {
  const open = state.tasks.filter(isWaiting);
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const since = (t: Task) => t.waiting!.since;
  const yes = open.filter((t) => t.waiting!.on === "me").sort((a, b) => (since(a) < since(b) ? -1 : 1));
  const people = new Map<string, PersonGroup>();
  for (const t of open) {
    const w = t.waiting!;
    if (w.on !== "person") continue;
    const who = w.who?.trim() || "Someone";
    const key = personKey(who);
    const g = people.get(key) ?? { who, tasks: [], days: 0, oldest: w };
    g.tasks.push(t);
    if (w.since < g.oldest.since) g.oldest = w;
    g.days = daysBetween(g.oldest.since, today);
    people.set(key, g);
  }
  const onTasks = open
    .filter((t) => t.waiting!.on === "task")
    .map((t) => ({ task: t, blocker: t.waiting!.taskId ? byId.get(t.waiting!.taskId) : undefined }));
  return { yes, people: [...people.values()].sort((a, b) => b.days - a.days || a.who.localeCompare(b.who)), onTasks };
}

export interface WaitingTidy {
  /** Waiting on a task that's now done, dropped or deleted: stop waiting. */
  release: string[];
  /** Chase to-dos to add today (one per person), and the tasks they cover. */
  chases: { who: string; task: Task; covers: string[] }[];
}

/** What to change when the app opens or a new day starts. */
export function tidyWaiting(state: AppState, today: string, nowIso: string): WaitingTidy {
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const release: string[] = [];
  const due = new Map<string, { who: string; tasks: Task[] }>();
  for (const t of state.tasks) {
    if (!isWaiting(t)) continue;
    const w = t.waiting!;
    if (w.on === "task") {
      const blocker = w.taskId ? byId.get(w.taskId) : undefined;
      if (!blocker || blocker.status !== "todo") release.push(t.id);
      continue;
    }
    const day = chaseDay(w);
    if (day && day <= today) {
      const key = personKey(w.who!);
      const g = due.get(key) ?? { who: w.who!.trim(), tasks: [] };
      g.tasks.push(t);
      due.set(key, g);
    }
  }
  const chases = [...due.values()]
    .filter((g) => !byId.has(chaseId(g.who, today)))
    .map((g) => ({ who: g.who, task: chaseTask(g.who, g.tasks, today, nowIso), covers: g.tasks.map((t) => t.id) }));
  return { release, chases };
}

/** A short to-do for today, no time set: "Chase Nestor", listing what you're waiting on. */
export function chaseTask(who: string, tasks: Task[], today: string, nowIso: string): Task {
  const first = tasks[0];
  return {
    id: chaseId(who, today),
    title: `Chase ${who}`,
    notes: `Waiting on ${who} for:\n${tasks.map((t) => `- ${t.title}`).join("\n")}`,
    listId: first?.listId ?? null,
    tags: [],
    priority: 2,
    day: today,
    time: null,
    duration: 15,
    deadline: null,
    kind: "flexible",
    status: "todo",
    createdAt: nowIso,
    closedAt: null,
    projectId: tasks.every((t) => t.projectId === first?.projectId) ? (first?.projectId ?? null) : null,
  };
}

/** The line under the Waiting box in the task editor. */
export function waitingHint(w: Waiting, today: string, blockerTitle?: string): string {
  const start = daysBetween(w.since, today) === 0 ? "Waiting since today" : `Waiting ${waitedText(w, today)}`;
  const parts = [`${start}. Auto-move leaves it alone.`];
  if (w.on === "person") {
    const day = chaseDay(w);
    const who = w.who?.trim();
    if (day && who) parts.push(day <= today ? `"Chase ${who}" goes on today.` : `On ${shortDate(day)} it comes back as "Chase ${who}".`);
  } else if (w.on === "task") {
    parts.push(blockerTitle ? `It comes back when "${blockerTitle}" is done.` : "Pick the task it waits for.");
  } else parts.push("It sits under Needs your yes on Home until you say yes or no.");
  return parts.join(" ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
