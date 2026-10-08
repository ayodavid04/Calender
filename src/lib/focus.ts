import { addDays } from "./dates";
import type { AppState, Task } from "./types";

/** A running (or paused) Pomodoro. Kept per device, so it survives the app being closed. */
export interface FocusTimer {
  taskId: string | null;
  title: string;
  phase: "focus" | "break";
  /** When the current phase ends, while running. */
  endsAt: number | null;
  /** Time left, while paused. */
  leftMs: number | null;
  /** When the current focus phase began (for logging a stopped-early session). */
  phaseStartedAt: number;
  focusMin: number;
  breakMin: number;
}

export const timeLeft = (t: FocusTimer, now: number) => (t.endsAt !== null ? Math.max(0, t.endsAt - now) : (t.leftMs ?? 0));

export interface Advance {
  timer: FocusTimer | null;
  /** Minutes of focus to log against the task, if a focus phase just finished. */
  logMinutes: number;
  /** A phase ended while we weren't looking (or just now): ping the user. */
  ended: "focus" | "break" | null;
}

/**
 * Moves the timer on to wherever it should be at `now`. A finished focus phase logs its minutes and
 * starts the break; a finished break ends the timer. Works after the phone was locked for an hour too.
 */
export function advance(t: FocusTimer, now: number): Advance {
  if (t.endsAt === null || now < t.endsAt) return { timer: t, logMinutes: 0, ended: null };
  if (t.phase === "focus") {
    const breakEnds = t.endsAt + t.breakMin * 60000;
    if (now >= breakEnds) return { timer: null, logMinutes: t.focusMin, ended: "break" };
    return {
      timer: { ...t, phase: "break", endsAt: breakEnds, leftMs: null, phaseStartedAt: t.endsAt },
      logMinutes: t.focusMin,
      ended: "focus",
    };
  }
  return { timer: null, logMinutes: 0, ended: "break" };
}

/** Minutes worth logging when stopped early: whole minutes focused, if at least one. */
export function minutesSoFar(t: FocusTimer, now: number): number {
  if (t.phase !== "focus") return 0;
  const focusedMs = t.focusMin * 60000 - timeLeft(t, now);
  return Math.max(0, Math.floor(focusedMs / 60000));
}

export interface FocusStats {
  today: number;
  week: number;
  byList: { name: string; color: string; minutes: number }[];
  byTask: { id: string; title: string; minutes: number }[];
}

/** Focus time today and over the last 7 days, split by list and by task. */
export function focusStats(state: AppState, today: string): FocusStats {
  const from = addDays(today, -6);
  const lists = new Map(state.lists.map((l) => [l.id, l]));
  const byList = new Map<string, { name: string; color: string; minutes: number }>();
  const byTask: FocusStats["byTask"] = [];
  let todayMin = 0;
  let week = 0;
  for (const t of state.tasks) {
    let mine = 0;
    for (const s of t.focus ?? []) {
      if (s.day < from || s.day > today) continue;
      mine += s.minutes;
      if (s.day === today) todayMin += s.minutes;
    }
    if (!mine) continue;
    week += mine;
    byTask.push({ id: t.id, title: t.title, minutes: mine });
    const l = t.listId ? lists.get(t.listId) : undefined;
    const key = l?.id ?? "inbox";
    const row = byList.get(key) ?? { name: l?.name ?? "Inbox", color: l?.color ?? "#8a847b", minutes: 0 };
    row.minutes += mine;
    byList.set(key, row);
  }
  return {
    today: todayMin,
    week,
    byList: [...byList.values()].sort((a, b) => b.minutes - a.minutes),
    byTask: byTask.sort((a, b) => b.minutes - a.minutes).slice(0, 8),
  };
}

/** The task's focus log with a new session added. */
export function withSession(t: Task, day: string, minutes: number): Task["focus"] {
  return [...(t.focus ?? []), { day, minutes }];
}
