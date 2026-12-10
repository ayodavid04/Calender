import { addDays } from "./dates";
import type { AppState, Priority, Task } from "./types";
import { dayOf } from "./views";

export type Box = "do" | "plan" | "quick" | "later";

export const BOXES: { id: Box; title: string; hint: string }[] = [
  { id: "do", title: "Do now", hint: "Important and due soon" },
  { id: "plan", title: "Plan", hint: "Important, not urgent yet" },
  { id: "quick", title: "Quick wins", hint: "Due soon, less important" },
  { id: "later", title: "Later", hint: "Neither: drop or park" },
];

/** Due within this many days (or overdue) counts as urgent. */
export const URGENT_DAYS = 2;

export const isImportant = (t: Task) => t.priority >= 2;

export function isUrgent(t: Task, today: string): boolean {
  if (t.urgent != null) return t.urgent;
  const d = dayOf(t);
  if (d === null) return false;
  const due = t.deadline && t.deadline < d ? t.deadline : d;
  return due <= addDays(today, URGENT_DAYS - 1);
}

export function boxOf(t: Task, today: string): Box {
  const important = isImportant(t);
  const urgent = isUrgent(t, today);
  return important ? (urgent ? "do" : "plan") : urgent ? "quick" : "later";
}

/**
 * Sorts open to-dos and today's routine slots into the four boxes by themselves:
 * important = high or medium priority, urgent = overdue or due within two days.
 * Routine slots on other days are left out, or two weeks of copies would bury everything, and so are
 * routine breaks and meals (no priority), which aren't decisions.
 */
export function buildMatrix(state: AppState, today: string, listId: string | null = null): Record<Box, Task[]> {
  const out: Record<Box, Task[]> = { do: [], plan: [], quick: [], later: [] };
  for (const t of state.tasks) {
    if (t.status !== "todo" || t.waiting) continue;
    if (t.routineId && (t.day !== today || t.priority === 0)) continue;
    if (listId && t.listId !== listId) continue;
    out[boxOf(t, today)].push(t);
  }
  for (const box of Object.keys(out) as Box[]) {
    out[box].sort((a, b) => {
      if (a.priority !== b.priority) return b.priority - a.priority;
      const da = dayOf(a) ?? "9999";
      const db = dayOf(b) ?? "9999";
      if (da !== db) return da < db ? -1 : 1;
      return (a.time ?? "99") < (b.time ?? "99") ? -1 : 1;
    });
  }
  return out;
}

/** What to change on a task the user moved into another box. */
export function moveToBox(t: Task, box: Box, today: string): Partial<Task> {
  const wantImportant = box === "do" || box === "plan";
  const wantUrgent = box === "do" || box === "quick";
  const patch: Partial<Task> = {};
  if (wantImportant !== isImportant(t)) patch.priority = (wantImportant ? 2 : 1) as Priority;
  if (wantUrgent !== isUrgent({ ...t, urgent: null }, today)) patch.urgent = wantUrgent;
  else if (t.urgent != null) patch.urgent = null;
  return patch;
}
