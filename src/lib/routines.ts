import { addDays, fmtTime, hm, parseYmd, toDate, ymd } from "./dates";
import type { AppState, Routine, Task } from "./types";

/**
 * Routines put copies of themselves on the calendar for the next two weeks.
 * Each copy is an ordinary flexible task (with routineId set), so moving, reminders,
 * "did you do it?" and ticking off all work on them like any other task.
 */

export const HORIZON_DAYS = 14;
const STEP = 15 * 60000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Monday of the week a day is in. */
export function weekStart(day: string): string {
  const d = parseYmd(day);
  return addDays(day, -((d.getDay() + 6) % 7));
}

/** The days a copy of this routine may sit on: its own day, or any day of its week. */
export function allowedDays(routine: Routine, occurrence: string): string[] {
  if (routine.freq.type === "perWeek") {
    const monday = occurrence.split("#")[0];
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }
  return [occurrence];
}

export function describeRoutine(r: Routine): string {
  const when =
    r.freq.type === "daily"
      ? "Every day"
      : r.freq.type === "days"
        ? sortWeek(r.freq.days).map((d) => DAY_NAMES[d]).join(", ")
        : `${r.freq.times}x a week`;
  const window = `${fmtTime(r.window.start)} to ${fmtTime(r.window.end)}`;
  const length = r.duration < 60 ? `${r.duration}m` : r.duration % 60 ? `${Math.floor(r.duration / 60)}h ${r.duration % 60}m` : `${r.duration / 60}h`;
  return `${when} · ${window} · ${length}`;
}

const sortWeek = (days: number[]) => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));

interface Span {
  start: number;
  end: number;
}

function busySpans(tasks: Task[], day: string): Span[] {
  const out: Span[] = [];
  for (const t of tasks) {
    if (t.status !== "todo" || t.day !== day || !t.time) continue;
    const start = toDate(t.day, t.time).getTime();
    out.push({ start, end: start + t.duration * 60000 });
  }
  return out;
}

/** A free start time inside the routine's window on `day`, trying its ideal time first. */
export function freeTimeOnDay(routine: Routine, day: string, tasks: Task[], now: Date): string | null {
  const busy = busySpans(tasks, day);
  const length = routine.duration * 60000;
  const winStart = toDate(day, routine.window.start).getTime();
  const winEnd = toDate(day, routine.window.end).getTime();
  const earliest = Math.max(winStart, Math.ceil(now.getTime() / STEP) * STEP);
  const fits = (start: number) =>
    start >= earliest && start + length <= winEnd && !busy.some((b) => start < b.end && b.start < start + length);

  if (routine.ideal) {
    const ideal = toDate(day, routine.ideal).getTime();
    if (fits(ideal)) return routine.ideal;
  }
  for (let start = earliest; start + length <= winEnd; start += STEP) {
    if (fits(start)) return hm(new Date(start));
  }
  return null;
}

/**
 * Whether today's slot is still ahead: its usual time hasn't passed (and its window hasn't closed).
 * Adding a routine at 3pm shouldn't create a morning slot that's already gone.
 */
const windowOpen = (routine: Routine, day: string, now: Date) =>
  toDate(day, routine.window.end).getTime() - routine.duration * 60000 > now.getTime() &&
  (!routine.ideal || toDate(day, routine.ideal).getTime() >= now.getTime());

/** Same id on every device, so phone and laptop never both add the same copy. */
export const copyId = (routineId: string, occurrence: string) => `r:${routineId}:${occurrence}`;

function makeCopy(routine: Routine, day: string, occurrence: string, time: string | null): Task {
  return {
    id: copyId(routine.id, occurrence),
    title: routine.title,
    listId: routine.listId,
    tags: [],
    notes: routine.notes ?? "",
    priority: routine.priority,
    day,
    time: time ?? routine.ideal ?? routine.window.start,
    duration: routine.duration,
    deadline: null,
    // A locked routine behaves like an appointment: it never moves.
    kind: routine.locked ? "fixed" : "flexible",
    status: "todo",
    createdAt: new Date().toISOString(),
    closedAt: null,
    issue: time || routine.locked ? null : "No free time in its window that day",
    routineId: routine.id,
    occurrence,
    reminders: routine.reminders ?? null,
    checklist: (routine.checklist ?? []).map((text, i) => ({ id: `${i}`, text, done: false })),
  };
}

/** Spread `need` picks across `days` (e.g. 2 of 7 days → Tue and Fri, not Mon and Tue). */
function spread(days: string[], need: number): string[] {
  if (need >= days.length) return days;
  return Array.from({ length: need }, (_, i) => days[Math.floor(((i + 0.5) * days.length) / need)]);
}

/**
 * Works out which routine copies are missing for the next two weeks and where they go.
 * Existing copies are never moved here, so running it again changes nothing.
 */
export function routineCopiesToAdd(state: AppState, now: Date): Task[] {
  const today = ymd(now);
  const horizon = Array.from({ length: HORIZON_DAYS }, (_, i) => addDays(today, i));
  const working = [...state.tasks];
  const added: Task[] = [];

  const add = (t: Task) => {
    working.push(t);
    added.push(t);
  };

  // Locked ones first, so flexible routines never take a locked one's slot.
  const ordered = [...(state.routines ?? [])].sort((a, b) => Number(!!b.locked) - Number(!!a.locked));
  for (const r of ordered) {
    if (!r.active) continue;
    const mine = working.filter((t) => t.routineId === r.id);
    const has = new Set(mine.map((t) => t.occurrence));

    if (r.freq.type === "daily" || r.freq.type === "days") {
      const days = r.freq.type === "daily" ? null : r.freq.days;
      for (const day of horizon) {
        if (days && !days.includes(parseYmd(day).getDay())) continue;
        if (has.has(day)) continue;
        if (day === today && !windowOpen(r, day, now)) continue;
        add(makeCopy(r, day, day, r.locked ? r.ideal ?? r.window.start : freeTimeOnDay(r, day, working, now)));
      }
      continue;
    }

    // X times a week: per week, top up to X copies on the freest-looking spread of days.
    const times = r.freq.times;
    const weeks = [...new Set(horizon.map(weekStart))];
    for (const monday of weeks) {
      const inWeek = mine.filter((t) => t.occurrence?.startsWith(`${monday}#`));
      const need = times - inWeek.length;
      if (need <= 0) continue;
      const taken = new Set(inWeek.map((t) => t.day));
      const candidates = horizon.filter(
        (d) => weekStart(d) === monday && !taken.has(d) && (d !== today || windowOpen(r, d, now)),
      );
      const withRoom = candidates.filter((d) => freeTimeOnDay(r, d, working, now));
      const picks = spread(withRoom.length >= need ? withRoom : candidates, need);
      let n = inWeek.length;
      for (const day of picks) {
        add(makeCopy(r, day, `${monday}#${++n}`, freeTimeOnDay(r, day, working, now)));
      }
    }
  }
  return added;
}

/** Ids of copies that should go: future, not done, and their routine is gone or paused. */
export function staleRoutineCopies(state: AppState, now: Date): string[] {
  const today = ymd(now);
  const live = new Set((state.routines ?? []).filter((r) => r.active).map((r) => r.id));
  return state.tasks
    .filter((t) => t.routineId && !live.has(t.routineId) && t.status === "todo" && (t.day ?? "") >= today)
    .map((t) => t.id);
}

/** How many in a row: copies for daily/certain-days routines, whole weeks for X-a-week ones. */
export function streak(routine: Routine, tasks: Task[], now: Date): number {
  const today = ymd(now);
  const copies = tasks
    .filter((t) => t.routineId === routine.id && t.day && (t.day < today || t.status !== "todo"))
    .sort((a, b) => (a.day! < b.day! ? 1 : -1));

  if (routine.freq.type !== "perWeek") {
    let n = 0;
    for (const c of copies) {
      if (c.status !== "done") break;
      n++;
    }
    return n;
  }

  const times = routine.freq.times;
  const byWeek = new Map<string, number>();
  for (const c of copies) if (c.status === "done") byWeek.set(weekStart(c.day!), (byWeek.get(weekStart(c.day!)) ?? 0) + 1);
  let n = 0;
  let monday = weekStart(today);
  // This week only counts once it's met; it doesn't break the streak while still in progress.
  if ((byWeek.get(monday) ?? 0) >= times) n++;
  for (;;) {
    monday = addDays(monday, -7);
    if ((byWeek.get(monday) ?? 0) >= times) n++;
    else break;
  }
  return n;
}
