import { addDays, toDate, todayYmd } from "./dates";
import { buildMatrix, type Box } from "./matrix";
import type { AppState, Task } from "./types";

/** A timed block on one day, with its start and end as epoch ms. */
export interface Block {
  task: Task;
  start: number;
  end: number;
}

export interface Gap {
  start: number;
  end: number;
}

const MIN = 60000;

/** Today's timed blocks (Won't Do left out), in time order. */
export function blocksOn(state: AppState, day: string): Block[] {
  return state.tasks
    .filter((t) => t.day === day && t.time && t.status !== "wont")
    .map((t) => {
      const start = toDate(day, t.time).getTime();
      return { task: t, start, end: start + t.duration * MIN };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Splits the day into what's finished, what's on now, and what's still to come. */
export function splitDay(blocks: Block[], now: number): { earlier: Block[]; current: Block | null; rest: Block[] } {
  const earlier = blocks.filter((b) => b.end <= now);
  const on = blocks.filter((b) => b.start <= now && b.end > now);
  // Two blocks overlapping now: the one that started last is the one you're in.
  const current = on.length ? on[on.length - 1] : null;
  const rest = blocks.filter((b) => b.start > now || (b.start <= now && b.end > now && b !== current));
  return { earlier, current, rest };
}

/**
 * Free time between now and the start of the day's last block, at least `min` minutes long.
 * After the last block nothing counts as free: that's the end of the day.
 */
export function freeGaps(blocks: Block[], now: number, min = 30): Gap[] {
  const ahead = blocks.filter((b) => b.end > now);
  if (!ahead.length) return [];
  const gaps: Gap[] = [];
  let cursor = now;
  for (const b of ahead) {
    if (b.start - cursor >= min * MIN) gaps.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  return gaps;
}

/** Big blocks stand out on the timeline; short everyday ones (dinner, reading) stay small. */
export function isBig(t: Task): boolean {
  // Locked routine blocks (dinner, bedtime) are everyday; a one-off appointment is not.
  return t.duration >= 60 || (t.kind === "fixed" && !t.routineId) || !!t.projectId || !!t.countdown;
}

const isOpenOverdue = (t: Task, today: string) =>
  t.status === "todo" && !t.waiting && ((t.day !== null && t.day < today) || (t.deadline !== null && t.deadline < today));

/**
 * Overdue, split in two. Old blocks are routine copies and blocks that come round again
 * (the same title is planned again for today or later), so missing one doesn't matter.
 * Everything else still needs a decision.
 */
export function overdueSplit(state: AppState, today: string): { matters: Task[]; old: Task[] } {
  const upcoming = new Set(state.tasks.filter((t) => t.status === "todo" && t.day && t.day >= today).map((t) => t.title.trim().toLowerCase()));
  const matters: Task[] = [];
  const old: Task[] = [];
  for (const t of state.tasks) {
    if (!isOpenOverdue(t, today)) continue;
    if (t.routineId || (t.time && upcoming.has(t.title.trim().toLowerCase()))) old.push(t);
    else matters.push(t);
  }
  const byDay = (a: Task, b: Task) => ((a.day ?? a.deadline ?? "") < (b.day ?? b.deadline ?? "") ? 1 : -1);
  return { matters: matters.sort(byDay), old: old.sort(byDay) };
}

/** True for an overdue block that comes round again, so lists like Priorities can leave it out. */
export function oldBlockIds(state: AppState, today: string): Set<string> {
  return new Set(overdueSplit(state, today).old.map((t) => t.id));
}

/**
 * Schedule blocks rather than to-dos: routine copies, and timed sessions planned on more than one day
 * (gym A, gym B...). Priorities leaves these out; they live on the calendar.
 */
export function scheduleBlockIds(state: AppState): Set<string> {
  const days = new Map<string, Set<string>>();
  for (const t of state.tasks) {
    if (t.status !== "todo" || !t.time || !t.day) continue;
    const key = t.title.trim().toLowerCase();
    days.set(key, (days.get(key) ?? new Set()).add(t.day));
  }
  return new Set(
    state.tasks.filter((t) => t.routineId || (t.time && (days.get(t.title.trim().toLowerCase())?.size ?? 0) > 1)).map((t) => t.id),
  );
}

export type ComingKind = "event" | "deadline" | "countdown" | "project";

export interface Coming {
  key: string;
  day: string;
  time: string | null;
  title: string;
  kind: ComingKind;
  taskId?: string;
  projectId?: string;
}

/** The important things in the next week: appointments, deadlines, countdowns and project due dates. Not today. */
export function comingUp(state: AppState, today: string, days = 7): Coming[] {
  const from = addDays(today, 1);
  const to = addDays(today, days);
  const inRange = (d: string | null) => !!d && d >= from && d <= to;
  const out: Coming[] = [];
  for (const t of state.tasks) {
    if (t.status !== "todo" || t.routineId || t.waiting) continue;
    if (t.countdown && inRange(t.day)) out.push({ key: t.id, day: t.day!, time: t.time, title: t.title, kind: "countdown", taskId: t.id });
    else if (t.kind === "fixed" && inRange(t.day)) out.push({ key: t.id, day: t.day!, time: t.time, title: t.title, kind: "event", taskId: t.id });
    else if (inRange(t.deadline)) out.push({ key: t.id, day: t.deadline!, time: null, title: t.title, kind: "deadline", taskId: t.id });
  }
  for (const p of state.projects ?? []) {
    if (p.status !== "done" && inRange(p.due)) out.push({ key: `p:${p.id}`, day: p.due!, time: null, title: `${p.name} due`, kind: "project", projectId: p.id });
  }
  return out.sort((a, b) => (a.day + (a.time ?? "99") < b.day + (b.time ?? "99") ? -1 : 1));
}

/**
 * What to suggest for a free gap: today's to-dos with no time first, then today's blocks
 * that ended without being done (routine blocks last). With none of those, each project's next step,
 * then overdue to-dos that still matter, so a free gap always has a 25 minute offer.
 */
export function gapCandidates(state: AppState, today: string, now: number, nextSteps: Task[] = [], overdue: Task[] = []): Task[] {
  const open = state.tasks.filter((t) => t.status === "todo" && !t.waiting && t.day === today);
  const untimed = open.filter((t) => !t.time).sort((a, b) => b.priority - a.priority);
  const missed = open
    .filter((t) => t.time && toDate(today, t.time).getTime() + t.duration * MIN <= now)
    .sort((a, b) => Number(!!a.routineId) - Number(!!b.routineId) || b.priority - a.priority);
  const seen = new Set<string>();
  return [...untimed, ...missed, ...nextSteps, ...overdue].filter((t) => !seen.has(t.id) && !!seen.add(t.id));
}

/**
 * What a note written now is most likely about: the block on now, or else the one that ended in the last
 * 45 minutes (you write how it went just after). The note links to it unless you take the link off.
 */
export function noteTarget(state: AppState, now: number): Task | undefined {
  const blocks = blocksOn(state, todayYmd(new Date(now)));
  const on = blocks.filter((b) => b.start <= now && b.end > now);
  if (on.length) return on[on.length - 1].task;
  const ended = blocks.filter((b) => b.end <= now && b.end > now - 45 * MIN).sort((a, b) => a.end - b.end);
  return ended[ended.length - 1]?.task;
}

/**
 * The Eisenhower boxes as Priorities and Home show them: no old blocks, routine slots or repeating sessions
 * (those are schedule, not priorities), narrowed to one list ("list:<id>") or project ("project:<id>") if asked.
 */
export function priorityBoxes(state: AppState, today: string, filter: string | null = null): Record<Box, Task[]> {
  const skip = new Set([...oldBlockIds(state, today), ...scheduleBlockIds(state)]);
  const all = buildMatrix(state, today);
  const keep = (t: Task) =>
    !skip.has(t.id) && (!filter || (filter.startsWith("list:") ? `list:${t.listId}` === filter : `project:${t.projectId}` === filter));
  for (const b of Object.keys(all) as Box[]) all[b] = all[b].filter(keep);
  return all;
}
