import { describe, expect, it } from "vitest";
import { autoFor, blockChoices, blocksAt, clockDay, clockDays, forFields, forText, noteFor } from "./madeFor";
import { filterNotes, type Note } from "./notesCore";
import type { AppState, Task } from "./types";

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id,
  title: id,
  notes: "",
  listId: null,
  tags: [],
  priority: 0,
  day: null,
  time: null,
  duration: 30,
  deadline: null,
  kind: "flexible" as Task["kind"],
  status: "todo",
  createdAt: "2026-12-01T09:00:00Z",
  closedAt: null,
  ...over,
});
/** A local time on 10 Dec 2026, as the app stores it. */
const at = (h: number, m = 0, day = 10) => new Date(2026, 11, day, h, m).getTime();
const iso = (h: number, m = 0, day = 10) => new Date(at(h, m, day)).toISOString();
const note = (id: string, over: Partial<Note> = {}): Note => ({
  id,
  space_id: null,
  section_id: null,
  project_id: null,
  part_id: null,
  task_id: null,
  author: "me",
  kind: "note",
  title: null,
  body: `${id} body`,
  tidy: null,
  feeling: null,
  day: null,
  images: [],
  created_at: iso(12),
  updated_at: iso(12),
  deleted_at: null,
  ...over,
});
const state = (tasks: Task[]) => ({ tasks, lists: [] }) as unknown as AppState;

const gym = task("gym", { title: "Gym A", day: "2026-12-10", time: "09:00", duration: 60 });
const aw = task("aw", { title: "AW 1.3 Write down your choices", day: "2026-12-10", time: "11:00", duration: 90 });
const night = task("night", { title: "Night check", day: "2026-12-10", time: "22:30", duration: 15 });
const day = state([gym, aw, night]);

describe("what a new note is for", () => {
  it("is While doing the block on now", () => {
    const c = blockChoices(day, at(11, 20));
    expect(c.on?.task.id).toBe("aw");
    expect(autoFor(c.on)).toEqual({ kind: "while", block: c.on });
    expect(c.done.map((b) => b.task.id)).toEqual(["gym"]);
    expect(c.next?.task.id).toBe("night");
  });

  it("is Random when nothing is on", () => {
    const c = blockChoices(day, at(14));
    expect(c.on).toBeNull();
    expect(autoFor(c.on).kind).toBe("random");
    // Finished blocks, the latest first, for After finishing.
    expect(c.done.map((b) => b.task.id)).toEqual(["aw", "gym"]);
  });

  it("saves the block with While and After, and none with Random", () => {
    expect(forFields("after", { id: "aw", title: "AW 1.3" })).toEqual({ made_for: "after", block_id: "aw", block_title: "AW 1.3" });
    expect(forFields("random", { id: "aw", title: "AW 1.3" })).toEqual({ made_for: "random", block_id: null, block_title: null });
    expect(forFields("while", null)).toEqual({ made_for: "while", block_id: null, block_title: null });
  });
});

describe("the label a note shows", () => {
  it("uses what was saved with it", () => {
    const n = note("a", { made_for: "after", block_id: "gone", block_title: "Old block" });
    expect(noteFor(n, day)).toEqual({ kind: "after", block: "Old block" });
    expect(forText(noteFor(n, day)!)).toBe("After finishing: Old block");
    expect(forText(noteFor(note("b", { made_for: "random" }), day)!)).toBe("Random");
  });

  it("gives Claude's and the agents' notes none", () => {
    expect(noteFor(note("c", { author: "claude", kind: "evidence" }), day)).toBeNull();
    expect(noteFor(note("d", { author: "Trading desk", kind: "decision" }), day)).toBeNull();
  });

  it("guesses for notes from before labels, from the linked block's times", () => {
    expect(noteFor(note("e", { task_id: "aw", created_at: iso(11, 30) }), day)).toEqual({ kind: "while", block: "AW 1.3 Write down your choices" });
    expect(noteFor(note("f", { task_id: "aw", kind: "session", created_at: iso(12, 40) }), day)?.kind).toBe("after");
    // The block was cleared out: a session counts as After finishing, a linked note as While doing.
    expect(noteFor(note("g", { task_id: "gone", kind: "session" }), day)).toEqual({ kind: "after", block: null });
    expect(noteFor(note("h", { task_id: "x", created_at: iso(14) }), state([task("x", { title: "Undated" }), aw]))).toEqual({ kind: "while", block: "Undated" });
    // Nothing linked: the clock decides, as it does for new notes.
    expect(noteFor(note("i", { created_at: iso(11, 1) }), day)).toEqual({ kind: "while", block: "AW 1.3 Write down your choices" });
    expect(noteFor(note("j", { created_at: iso(14) }), day)).toEqual({ kind: "random", block: null });
  });

  it("offers the blocks around when a note was written, to change it", () => {
    const around = blocksAt(day, iso(11, 15));
    expect(around.on?.task.id).toBe("aw");
    expect(around.done?.task.id).toBe("gym");
  });
});

describe("your day by the clock", () => {
  const notes = [
    note("n1", { created_at: iso(9, 30), made_for: "while", block_id: "gym", block_title: "Gym A" }),
    note("n2", { created_at: iso(13), made_for: "after", block_id: "aw", block_title: "AW 1.3" }),
    note("n3", { created_at: iso(15), made_for: "random" }),
    note("n4", { created_at: iso(15, 5), author: "claude", kind: "agent" }),
    note("old", { created_at: iso(10, 0, 7) }),
  ];

  it("puts blocks and your notes in time order and counts what each was for", () => {
    const d = clockDay(day, notes, "2026-12-10");
    expect(d.rows.map((r) => r.block?.task.id ?? r.note!.id)).toEqual(["gym", "n1", "aw", "n2", "n3", "night"]);
    expect(d.notes).toBe(3);
    expect(d.blocks).toBe(3);
    expect(d.counts).toEqual({ while: 1, after: 1, random: 1 });
  });

  it("offers the latest days you wrote on, and today when it has blocks", () => {
    expect(clockDays(day, notes, at(16))).toEqual(["2026-12-07", "2026-12-10"]);
    expect(clockDays(state([]), [note("x", { created_at: iso(9, 0, 3) })], at(16))).toEqual(["2026-12-03"]);
    expect(clockDays(day, [1, 2, 3, 4].map((d) => note(`d${d}`, { created_at: iso(9, 0, d) })), at(16), 3)).toEqual(["2026-12-03", "2026-12-04", "2026-12-10"]);
  });
});

describe("From Claude", () => {
  it("holds decisions, evidence and agent notes, and anything Claude or an agent wrote", () => {
    const notes = [
      note("mine"),
      note("session", { kind: "session" }),
      note("dec", { kind: "decision", author: "Trading desk" }),
      note("ev", { kind: "evidence", author: "claude" }),
      note("ag", { kind: "agent", author: "claude" }),
      note("cl", { kind: "note", author: "claude" }),
    ];
    expect(filterNotes(notes, { fromClaude: true }).map((n) => n.id)).toEqual(["dec", "ev", "ag", "cl"]);
  });
});
