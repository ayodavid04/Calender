import { addDays } from "../lib/dates";
import { parseQuickAdd } from "../lib/quickAdd";
import type { AppState, Task } from "../lib/types";

export interface WidgetItem {
  title: string;
  day: string;
  start: string;
  end: string;
  list: string;
  color: string;
  locked: boolean;
}

export interface WidgetData {
  now: WidgetItem | null;
  next: WidgetItem[];
  left: number;
  /** When the widget should ask again: the next start or end, as an ISO time. */
  refreshAt: string | null;
}

/** Wall-clock day and time in `tz` right now, e.g. { day: "2026-10-08", time: "14:05" }. */
export function localNow(tz: string, at = Date.now()): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(at));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** When a timed task ends, rolling into the next day if it runs past midnight. */
function endOf(t: Task): { day: string; time: string } {
  const [h, m] = t.time!.split(":").map(Number);
  const total = h * 60 + m + t.duration;
  const pad = (n: number) => String(n).padStart(2, "0");
  const mins = total % 1440;
  return { day: addDays(t.day!, Math.floor(total / 1440)), time: `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}` };
}

/** What's on now and the next few things, from timed to-dos and routine slots that aren't done. */
export function widgetData(state: AppState, day: string, time: string, toUtcIso: (day: string, time: string) => string): WidgetData {
  const lists = new Map(state.lists.map((l) => [l.id, l]));
  const item = (t: Task): WidgetItem => {
    const e = endOf(t);
    return {
      title: t.title,
      day: t.day!,
      start: t.time!,
      end: e.time,
      list: (t.listId && lists.get(t.listId)?.name) || "Inbox",
      color: (t.listId && lists.get(t.listId)?.color) || "#8a847b",
      locked: t.kind === "fixed",
    };
  };
  const key = (d: string, tm: string) => `${d} ${tm}`;
  const nowKey = key(day, time);
  const timed = state.tasks
    .filter((t) => t.status === "todo" && t.day && t.time && t.day >= day && t.day <= addDays(day, 1))
    .sort((a, b) => (key(a.day!, a.time!) < key(b.day!, b.time!) ? -1 : 1));

  // Several things can overlap now (sleep runs under nothing, but a task can sit inside a block): show the latest to start.
  const running = timed.filter((t) => key(t.day!, t.time!) <= nowKey && key(endOf(t).day, endOf(t).time) > nowKey);
  const current = running[running.length - 1] ?? null;
  const upcoming = timed.filter((t) => key(t.day!, t.time!) > nowKey);
  const left = timed.filter((t) => t.day === day && key(endOf(t).day, endOf(t).time) > nowKey).length;

  const times = [...(current ? [key(endOf(current).day, endOf(current).time)] : []), ...(upcoming[0] ? [key(upcoming[0].day!, upcoming[0].time!)] : [])].sort();
  const soonest = times[0];
  return {
    now: current ? item(current) : null,
    next: upcoming.slice(0, 3).map(item),
    left,
    refreshAt: soonest ? toUtcIso(soonest.slice(0, 10), soonest.slice(11)) : null,
  };
}

/**
 * A task typed into the widget ("Call Gaz tomorrow 3pm ~trav !high"), read the same way as the app's add box.
 * `wallClock` is the user's local time expressed as a Date whose local fields hold their wall-clock time.
 */
export function taskFromText(text: string, state: AppState, wallClock: Date, id: string, nowIso: string): Task {
  const p = parseQuickAdd(text, state.lists, wallClock);
  return {
    id,
    title: p.title || text.trim(),
    notes: "",
    listId: p.listId,
    tags: p.tags,
    priority: p.priority ?? 0,
    day: p.day,
    time: p.day ? p.time : null,
    duration: p.duration ?? 30,
    deadline: p.deadline,
    kind: p.kind ?? "flexible",
    status: "todo",
    createdAt: nowIso,
    updatedAt: nowIso,
    closedAt: null,
  };
}
