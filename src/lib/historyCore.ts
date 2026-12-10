import { daysBetween, waitedText } from "./waiting";
import type { AppState, Task, Waiting } from "./types";

/**
 * A task's History: who changed what, and why it moved. Pure: the store calls describeChange on every edit
 * made on this device, and the task editor lays the saved lines out with buildTimeline.
 * History lives in its own table (cloud: `history`), never in the task, so syncing a task stays small.
 */

export interface HistoryEvent {
  id: string;
  taskId: string;
  at: string;
  /** "You", "Auto-move", "Planner" (the app tidying up by itself), "Claude"... */
  who: string;
  text: string;
  /** "added" for the line made when the task was created. */
  tag?: string | null;
}

/** The day History started being kept. Changes before it only show as "Changed". */
export const HISTORY_START = "2026-12-11T00:00:00.000Z";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PRIORITY = ["None", "Low", "Medium", "High"];

/** "Thu 11 Dec" (always the date: History is read days later, so "Tomorrow" would be wrong). */
export function dayText(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function timeText(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const h12 = h % 12 || 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "pm" : "am"}`;
}

const slot = (day: string, time: string | null) => (time ? `${dayText(day)}, ${timeText(time)}` : dayText(day));

/** "Thu 30 Oct, 9:45pm" for when a line happened. */
export function whenText(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = timeText(`${d.getHours()}:${d.getMinutes()}`);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, now)) return `Today, ${time}`;
  if (sameDay(d, new Date(now.getTime() - 86400000))) return `Yesterday, ${time}`;
  const base = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`}, ${time}`;
}

type Ctx = Pick<AppState, "lists" | "projects" | "clients" | "tasks">;

function projectName(ctx: Ctx, id: string | null | undefined): string | null {
  const p = id ? (ctx.projects ?? []).find((x) => x.id === id) : undefined;
  if (!p) return null;
  const c = p.clientId ? (ctx.clients ?? []).find((x) => x.id === p.clientId) : undefined;
  return c ? c.business || c.name : p.name;
}

function partName(ctx: Ctx, projectId: string | null | undefined, featureId: string | null | undefined): string | null {
  const p = projectId ? (ctx.projects ?? []).find((x) => x.id === projectId) : undefined;
  return p?.features.find((f) => f.id === featureId)?.title ?? null;
}

const listName = (ctx: Ctx, id: string | null) => (id ? ctx.lists.find((l) => l.id === id)?.name ?? null : "Inbox");

/** "Waiting on Nestor, chase after 5 days", "Waiting for "Logo approved"", "Waiting for your yes". */
export function waitingText(w: Waiting, ctx: Ctx): string {
  if (w.on === "person") {
    const who = w.who?.trim() || "someone";
    return `Waiting on ${who}${w.chaseDays != null ? `, chase after ${w.chaseDays} day${w.chaseDays === 1 ? "" : "s"}` : ""}`;
  }
  if (w.on === "task") {
    const t = w.taskId ? ctx.tasks.find((x) => x.id === w.taskId) : undefined;
    return t ? `Waiting for "${t.title}"` : "Waiting for another task";
  }
  return w.from ? `Waiting for your yes (asked by ${w.from})` : "Waiting for your yes";
}

const sameWaiting = (a: Waiting | null | undefined, b: Waiting | null | undefined) =>
  (!a && !b) || (!!a && !!b && a.on === b.on && (a.who ?? "") === (b.who ?? "") && (a.taskId ?? "") === (b.taskId ?? "") && (a.chaseDays ?? null) === (b.chaseDays ?? null));

/**
 * The lines one edit adds to a task's History. Empty when nothing worth keeping changed
 * (notes, steps, reminders and the like are left out, or History would be all noise).
 * `reason` is why auto-move moved it ("because of Doctor").
 */
export function describeChange(before: Task | undefined, after: Task, ctx: Ctx, reason?: string): { text: string; tag?: string }[] {
  if (!before) {
    // Routine copies are made two weeks at a time; "Added" on each would say nothing.
    if (after.routineId) return [];
    const where = after.projectId
      ? [projectName(ctx, after.projectId), partName(ctx, after.projectId, after.featureId)].filter(Boolean).join(", ")
      : listName(ctx, after.listId);
    const bits = [
      after.priority > 0 ? `${PRIORITY[after.priority]} priority` : "",
      after.day ? `on ${slot(after.day, after.time)}` : "no time set",
      after.deadline ? `deadline ${dayText(after.deadline)}` : "",
    ].filter(Boolean);
    const first = `Added${where ? ` to ${where}` : ""}.`;
    const rest = bits.join(", ");
    return [{ text: `${first} ${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`, tag: "added" }];
  }

  const out: { text: string; tag?: string }[] = [];
  const add = (text: string) => out.push({ text });

  if (before.title !== after.title && before.title.trim()) add(`Renamed from "${before.title}".`);

  if (before.status !== after.status) {
    if (after.status === "done") add("Done.");
    else if (after.status === "wont") add("Marked won't do.");
    else add("Opened again.");
  }

  const slotChanged = before.day !== after.day || before.time !== after.time;
  if (slotChanged && after.status === "todo") {
    const why = reason ? (reason.startsWith("because") ? `, ${reason}` : ` (${reason})`) : "";
    if (!after.day) add(after.waiting && !before.waiting ? "Taken off the calendar while it waits." : "Taken off the calendar.");
    else if (!before.day) add(`Put on ${slot(after.day, after.time)}${why}.`);
    else add(`Moved from ${slot(before.day, before.time)} to ${slot(after.day, after.time)}${why}.`);
  }

  if (after.issue && after.issue !== before.issue) add(`Couldn't fit it in: ${after.issue}.`);

  if ((before.deadline ?? null) !== (after.deadline ?? null)) {
    if (!after.deadline) add("Deadline taken off.");
    else if (!before.deadline) add(`Deadline set for ${dayText(after.deadline)}.`);
    else add(`Deadline moved from ${dayText(before.deadline)} to ${dayText(after.deadline)}.`);
  }

  if (before.priority !== after.priority) add(after.priority ? `Priority set to ${PRIORITY[after.priority]}.` : "Priority taken off.");
  if (before.duration !== after.duration && after.day) add(`Length changed to ${after.duration} min.`);
  if (before.kind !== after.kind) add(after.kind === "fixed" ? "Made an event (it won't be moved)." : "Made a flexible task.");

  if ((before.projectId ?? null) !== (after.projectId ?? null)) {
    const name = projectName(ctx, after.projectId);
    add(name ? `Added to ${name}.` : `Taken out of ${projectName(ctx, before.projectId) ?? "its project"}.`);
  } else if ((before.featureId ?? null) !== (after.featureId ?? null)) {
    const part = partName(ctx, after.projectId, after.featureId);
    add(part ? `Moved to the ${part} part.` : "Taken out of its part.");
  }
  if ((before.listId ?? null) !== (after.listId ?? null) && !(before.projectId !== after.projectId)) add(`Moved to ${listName(ctx, after.listId)}.`);

  if (!!before.doing !== !!after.doing && after.status === "todo") add(after.doing ? "Started (Doing on the board)." : "Back to To do on the board.");

  if (!sameWaiting(before.waiting, after.waiting)) {
    if (after.waiting) add(`Set to ${waitingText(after.waiting, ctx)}.`);
    else if (after.status === "todo") add("Not waiting any more.");
  } else if (after.waiting && before.waiting && (after.waiting.chasedAt ?? null) !== (before.waiting.chasedAt ?? null) && after.waiting.who) {
    add(`Chase ${after.waiting.who.trim()} put on your list.`);
  }

  return out;
}

export type TimelineItem =
  | { type: "event"; event: HistoryEvent; synthetic?: boolean }
  | { type: "gap"; days: number; trailing?: boolean };

/** Quiet spells shorter than this aren't worth a line. */
const GAP_DAYS = 7;

/**
 * The History list for a task: its saved lines in order, an "Added" line if History started after it was made,
 * and "Nothing changed for N days" between long quiet spells (and up to today if it's still open).
 */
export function buildTimeline(task: Task, events: HistoryEvent[], now: Date): TimelineItem[] {
  const byId = new Map<string, HistoryEvent>();
  for (const e of events) if (e.taskId === task.id) byId.set(e.id, e);
  const sorted = [...byId.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const items: TimelineItem[] = [];
  const list: { event: HistoryEvent; synthetic?: boolean }[] = [];
  if (!sorted.some((e) => e.tag === "added"))
    list.push({ event: { id: `added:${task.id}`, taskId: task.id, at: task.createdAt, who: "", text: "Added." }, synthetic: true });
  // Changed before History was kept: all we know is when. (Only if that change came before every saved line.)
  const last = task.updatedAt;
  const firstSaved = sorted[0] ? new Date(sorted[0].at).getTime() : Infinity;
  const lastMs = last ? new Date(last).getTime() : 0;
  if (last && last < HISTORY_START && lastMs < firstSaved - 60000 && lastMs - new Date(task.createdAt).getTime() > 60000)
    list.push({ event: { id: `changed:${task.id}`, taskId: task.id, at: last, who: "", text: "Changed. What changed is from before History was kept." }, synthetic: true });
  list.push(...sorted.map((event) => ({ event })));
  list.sort((a, b) => (a.event.at < b.event.at ? -1 : a.event.at > b.event.at ? 1 : 0));

  const today = localDay(now);
  let prev: string | null = null;
  for (const x of list) {
    if (prev) {
      const days = daysBetween(prev, localDay(new Date(x.event.at)));
      if (days >= GAP_DAYS) items.push({ type: "gap", days });
    }
    items.push({ type: "event", event: x.event, synthetic: x.synthetic });
    prev = x.event.at;
  }
  if (prev && task.status === "todo") {
    const days = daysBetween(prev, today);
    if (days >= GAP_DAYS) items.push({ type: "gap", days, trailing: true });
  }
  return items;
}

function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "24 days past its deadline" for an open task, or null. */
export function pastDeadline(task: Task, now: Date): number | null {
  if (task.status !== "todo" || !task.deadline) return null;
  const today = localDay(now);
  if (task.deadline >= today) return null;
  return daysBetween(`${task.deadline}T12:00:00`, today);
}

export { waitedText };
