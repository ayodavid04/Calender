import { addDays, fmtDay, hm, parseYmd, toDate, ymd } from "./dates";
import { allowedDays } from "./routines";
import type { List, Routine, Settings, Task } from "./types";

/**
 * Moves flexible tasks when something gets in their way. Pure: takes a snapshot, returns what to change.
 *
 *  clash   the user just placed `taskId`; flexible tasks underneath it move to the next free slot.
 *          The placed task itself never moves, and neither does anything fixed.
 *  missed  the user didn't do `taskId`; it moves to the next free slot from now.
 *
 * A new slot is the earliest gap that fits the whole task, inside its list's working hours,
 * before its deadline. If pushing out lower priority flexible tasks would get it done on an
 * earlier day (or there's no gap at all), it does that, and they get moved the same way.
 * If it still doesn't fit, it's reported as unplaced.
 */

export type Trigger =
  | { type: "clash"; taskId: string }
  | { type: "missed"; taskId: string }
  /** "Find a time for me": put a task with no time into the next good slot. */
  | { type: "place"; taskId: string };

export interface Move {
  taskId: string;
  title: string;
  from: { day: string | null; time: string | null };
  to: { day: string; time: string };
  reason: string;
}

export interface Unplaced {
  taskId: string;
  title: string;
  reason: string;
}

export interface ReplanResult {
  moves: Move[];
  unplaced: Unplaced[];
}

export interface ReplanInput {
  tasks: Task[];
  lists: List[];
  settings: Settings;
  routines?: Routine[];
  now: Date;
  trigger: Trigger;
}

const STEP = 15 * 60000;
const HORIZON_DAYS = 14;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

interface Span {
  start: number;
  end: number;
}

const roundUp = (ms: number) => Math.ceil(ms / STEP) * STEP;
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
// A waiting flexible task neither moves nor blocks (it normally has no time anyway). A waiting appointment still blocks.
const isTimed = (t: Task) => t.status === "todo" && !(t.waiting && t.kind === "flexible") && !!t.day && !!t.time;
const spanOf = (t: Task): Span => {
  const start = toDate(t.day!, t.time).getTime();
  return { start, end: start + t.duration * 60000 };
};

export function replan({ tasks, lists, settings, routines = [], now, trigger }: ReplanInput): ReplanResult {
  const byId = new Map(tasks.map((t) => [t.id, { ...t }]));
  const original = new Map(tasks.map((t) => [t.id, { day: t.day, time: t.time }]));
  const nowMs = roundUp(now.getTime());

  const pinned = new Set<string>(); // never moved or pushed out in this run
  const floating = new Set<string>(); // being moved, so not blocking anything
  const bumped = new Set<string>(); // already pushed out once, can't be pushed again
  const queue: { id: string; reason: string; from: number }[] = [];
  const moves = new Map<string, Move>();
  const unplaced: Unplaced[] = [];

  // A routine slot that "holds tasks" is time for its list's to-dos, so those can sit inside it.
  const holds = new Set(routines.filter((r) => r.holdsTasks).map((r) => r.id));
  const containerFor = (block: Task, t: Task) =>
    !t.routineId && t.listId !== null && !!block.routineId && holds.has(block.routineId) && block.listId === t.listId;

  if (trigger.type === "clash") {
    const cause = byId.get(trigger.taskId);
    if (!cause || !isTimed(cause)) return { moves: [], unplaced: [] };
    pinned.add(cause.id);
    const causeSpan = spanOf(cause);
    for (const t of byId.values()) {
      if (t.id === cause.id || !isTimed(t) || t.kind !== "flexible") continue;
      if (containerFor(cause, t) || containerFor(t, cause)) continue; // a to-do inside its own block is fine
      const s = spanOf(t);
      if (!overlaps(s, causeSpan) || s.end <= now.getTime()) continue; // leave the past alone
      queue.push({ id: t.id, reason: `because of ${cause.title}`, from: Math.max(nowMs, s.start) });
      floating.add(t.id);
    }
  } else {
    const t = byId.get(trigger.taskId);
    if (!t || t.status !== "todo" || t.kind !== "flexible" || t.waiting) return { moves: [], unplaced: [] };
    queue.push({ id: t.id, reason: trigger.type === "place" ? "found a free slot" : "because you didn't get to it", from: nowMs });
    floating.add(t.id);
  }

  const routineOf = (t: Task) => (t.routineId ? routines.find((r) => r.id === t.routineId) : undefined);

  const windowFor = (t: Task, day: string): Span | null => {
    // A routine's copy stays inside the routine's own window, on its day (or its week).
    const routine = routineOf(t);
    if (routine) {
      if (!allowedDays(routine, t.occurrence ?? t.day!).includes(day)) return null;
      const start = toDate(day, routine.window.start).getTime();
      const end = toDate(day, routine.window.end).getTime();
      return end > start ? { start, end } : null;
    }
    const hours = lists.find((l) => l.id === t.listId)?.hours ?? null;
    if (!(hours?.days ?? ALL_DAYS).includes(parseYmd(day).getDay())) return null;
    const start = toDate(day, hours?.start ?? settings.dayStart).getTime();
    const end = toDate(day, hours?.end ?? settings.dayEnd).getTime();
    return end > start ? { start, end } : null;
  };

  const blockers = (slot: Span, self: Task) => {
    const out: Task[] = [];
    for (const t of byId.values()) {
      if (t.id === self.id || floating.has(t.id) || !isTimed(t)) continue;
      if (containerFor(t, self)) continue;
      if (overlaps(spanOf(t), slot)) out.push(t);
    }
    return out;
  };

  /** Slots of routine blocks that hold this task's list. */
  const blocksFor = (t: Task) =>
    [...byId.values()].filter((b) => isTimed(b) && containerFor(b, t) && !floating.has(b.id)).map(spanOf);

  /** Earliest slot from `from` where `accept` says yes to the tasks in the way. */
  const findSlot = (
    t: Task,
    from: number,
    limit: number | null,
    accept: (inWay: Task[]) => boolean,
    where: (slot: Span) => boolean = () => true,
  ) => {
    const length = t.duration * 60000;
    let day = ymd(new Date(from));
    for (let i = 0; i < HORIZON_DAYS; i++, day = addDays(day, 1)) {
      const w = windowFor(t, day);
      if (!w) continue;
      for (let start = roundUp(Math.max(w.start, from)); start + length <= w.end; start += STEP) {
        const slot = { start, end: start + length };
        if (limit !== null && slot.end > limit) return null;
        if (!where(slot)) continue;
        const inWay = blockers(slot, t);
        if (accept(inWay)) return { slot, inWay };
      }
    }
    return null;
  };

  const place = (t: Task, slot: Span, reason: string) => {
    const d = new Date(slot.start);
    t.day = ymd(d);
    t.time = hm(d);
    floating.delete(t.id);
    const from = original.get(t.id)!;
    moves.set(t.id, { taskId: t.id, title: t.title, from, to: { day: t.day, time: t.time }, reason });
  };

  const tooLong = (t: Task, from: number) => {
    let day = ymd(new Date(from));
    for (let i = 0; i < 7; i++, day = addDays(day, 1)) {
      const w = windowFor(t, day);
      if (w && w.end - w.start >= t.duration * 60000) return false;
    }
    return true;
  };

  let guard = 0;
  while (queue.length && guard++ < 200) {
    // Most important first, then the nearest deadline.
    queue.sort((a, b) => {
      const ta = byId.get(a.id)!;
      const tb = byId.get(b.id)!;
      if (ta.priority !== tb.priority) return tb.priority - ta.priority;
      return (ta.deadline ?? "9999") < (tb.deadline ?? "9999") ? -1 : 1;
    });
    const { id, reason, from } = queue.shift()!;
    const t = byId.get(id)!;

    // A deadline already gone can't be met, so just find the soonest slot.
    const deadlineOk = t.deadline !== null && t.deadline >= ymd(new Date(from));
    let limit = deadlineOk ? toDate(addDays(t.deadline!, 1), null).getTime() : null;
    // A routine's copy can't leave its day (or its week).
    const routine = routineOf(t);
    if (routine) {
      const days = allowedDays(routine, t.occurrence ?? t.day!);
      const end = toDate(addDays(days[days.length - 1], 1), null).getTime();
      limit = limit === null ? end : Math.min(limit, end);
    }

    // "Find a time" tries the task's own routine blocks first (e.g. a Travinyx to-do in Travinyx building).
    const blocks = trigger.type === "place" && id === trigger.taskId ? blocksFor(t) : [];
    if (blocks.length) {
      const inBlock = findSlot(t, from, limit, (inWay) => inWay.length === 0, (slot) => blocks.some((b) => b.start <= slot.start && slot.end <= b.end));
      if (inBlock) {
        place(t, inBlock.slot, "in its routine block");
        continue;
      }
    }
    const free = findSlot(t, from, limit, (inWay) => inWay.length === 0);
    // Earliest slot that's either free or only holds less important flexible tasks.
    const room = findSlot(t, from, limit, (inWay) =>
      inWay.every((o) => o.kind === "flexible" && !pinned.has(o.id) && !bumped.has(o.id) && o.priority < t.priority),
    );

    // Push less important tasks aside only when it keeps this one on an earlier day.
    const bumpWins = !!room && room.inWay.length > 0 && (!free || ymd(new Date(room.slot.start)) < ymd(new Date(free.slot.start)));
    if (free && !bumpWins) {
      place(t, free.slot, reason);
      continue;
    }

    if (room) {
      for (const victim of room.inWay) {
        bumped.add(victim.id);
        floating.add(victim.id);
        queue.push({ id: victim.id, reason: `to make room for ${t.title}`, from: Math.max(nowMs, spanOf(victim).start) });
      }
      place(t, room.slot, reason);
      continue;
    }

    floating.delete(t.id); // stays where it was
    unplaced.push({
      taskId: t.id,
      title: t.title,
      reason: routine
        ? routine.freq.type === "perWeek"
          ? "No room left in its window this week"
          : "No room left in its window that day"
        : tooLong(t, from)
        ? "It's longer than its working hours"
        : deadlineOk
          ? `No free time before its deadline (${fmtDay(t.deadline!, now)})`
          : `No free time in the next ${HORIZON_DAYS} days`,
    });
  }

  // A task bumped and then put back exactly where it was hasn't really moved.
  const real = [...moves.values()].filter((m) => m.from.day !== m.to.day || m.from.time !== m.to.time);
  return { moves: real, unplaced };
}
