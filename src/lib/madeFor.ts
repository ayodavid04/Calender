import { fmtTime, hm, toDate, todayYmd, ymd } from "./dates";
import { blocksOn, type Block } from "./home";
import { MADE_FOR_WORD, type MadeFor, type Note } from "./notesCore";
import type { AppState } from "./types";

/**
 * What each note of yours was for: written while doing a block, after finishing one (the "Did you do it?" check),
 * or Random. Set when it's saved, from the clock; one tap changes it.
 */

/** Today's blocks as the note box offers them: the one on now, the finished ones (latest first), the next one. */
export function blockChoices(state: AppState, now: number): { all: Block[]; on: Block | null; done: Block[]; next: Block | null } {
  const all = blocksOn(state, todayYmd(new Date(now)));
  const onNow = all.filter((b) => b.start <= now && b.end > now);
  return {
    all,
    // Two blocks overlapping now: the one that started last is the one you're in.
    on: onNow.length ? onNow[onNow.length - 1] : null,
    done: all.filter((b) => b.end <= now).sort((a, b) => b.end - a.end),
    next: all.find((b) => b.start > now) ?? null,
  };
}

/** What a new note is for when you haven't picked: a block on now makes it While doing, anything else is Random. */
export function autoFor(on: Block | null): { kind: MadeFor; block: Block | null } {
  return on ? { kind: "while", block: on } : { kind: "random", block: null };
}

/** The fields a note is saved with. Random keeps no block. */
export function forFields(kind: MadeFor, block: { id: string; title: string } | null): Pick<Note, "made_for" | "block_id" | "block_title"> {
  return kind === "random" || !block ? { made_for: kind, block_id: null, block_title: null } : { made_for: kind, block_id: block.id, block_title: block.title };
}

export interface NoteFor {
  kind: MadeFor;
  /** The block's title, when there is one. */
  block: string | null;
}

/**
 * The label a note of yours shows. Notes saved before labels existed get the best guess from how they were
 * written: a linked block's own times when it still exists; a session counts as After finishing; then the same
 * clock rule new notes follow (a block on at that minute makes it While doing); a linked note is While doing.
 * Claude's and the agents' notes have no label: they keep their own kinds.
 */
export function noteFor(n: Note, state: AppState): NoteFor | null {
  if (n.author !== "me") return null;
  if (n.made_for) return { kind: n.made_for, block: n.made_for === "random" ? null : n.block_title ?? null };
  const task = n.task_id ? state.tasks.find((t) => t.id === n.task_id) : undefined;
  if (task?.day && task.time) {
    const start = toDate(task.day, task.time).getTime();
    const at = Date.parse(n.created_at);
    if (at >= start + task.duration * 60000) return { kind: "after", block: task.title };
    if (at >= start) return { kind: "while", block: task.title };
  }
  if (n.kind === "session") return { kind: "after", block: task?.title ?? null };
  const on = blocksAt(state, n.created_at).on;
  if (on) return { kind: "while", block: on.task.title };
  if (task) return { kind: "while", block: task.title };
  return { kind: "random", block: null };
}

/** "While doing: AW 1.3 Write down your choices and why", or "Random". */
export const forText = (f: NoteFor) => MADE_FOR_WORD[f.kind] + (f.block ? `: ${f.block}` : "");

/** For changing a saved note's label: the block on when it was written, and the last one finished before then. */
export function blocksAt(state: AppState, iso: string): { on: Block | null; done: Block | null } {
  const at = Date.parse(iso);
  const all = blocksOn(state, ymd(new Date(at)));
  const on = all.filter((b) => b.start <= at && b.end > at);
  const done = all.filter((b) => b.end <= at).sort((a, b) => b.end - a.end);
  return { on: on.length ? on[on.length - 1] : null, done: done[0] ?? null };
}

/** "Wed 9 Dec, 10:37pm": when a note is saved. */
export function stampLabel(at: number): string {
  const d = new Date(at);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}, ${fmtTime(hm(d))}`;
}

/* ---------- your day by the clock ---------- */

/**
 * The days the Journal's clock card offers, oldest first: the latest days you wrote notes on, plus today
 * when it has blocks. At most `max`.
 */
export function clockDays(state: AppState, notes: Note[], now: number, max = 3): string[] {
  const today = todayYmd(new Date(now));
  const days = new Set(notes.filter((n) => n.author === "me").map((n) => ymd(new Date(n.created_at))));
  if (blocksOn(state, today).length) days.add(today);
  return [...days]
    .filter((d) => d <= today)
    .sort()
    .slice(-max);
}

export interface ClockRow {
  at: number;
  block?: Block;
  note?: Note;
  noteFor?: NoteFor;
}

/** One day in time order: its blocks and your notes, each note at the minute you wrote it. */
export function clockDay(state: AppState, notes: Note[], day: string): { rows: ClockRow[]; notes: number; blocks: number; counts: Record<MadeFor, number> } {
  const blocks = blocksOn(state, day);
  const mine = notes.filter((n) => n.author === "me" && ymd(new Date(n.created_at)) === day);
  const counts: Record<MadeFor, number> = { while: 0, after: 0, random: 0 };
  const noteRows: ClockRow[] = mine.map((n) => {
    const f = noteFor(n, state)!;
    counts[f.kind]++;
    // A note written at a block's start minute sits just under it.
    return { at: Date.parse(n.created_at) + 0.5, note: n, noteFor: f };
  });
  const rows = [...blocks.map((b) => ({ at: b.start, block: b })), ...noteRows].sort((a, b) => a.at - b.at);
  return { rows, notes: mine.length, blocks: blocks.length, counts };
}
