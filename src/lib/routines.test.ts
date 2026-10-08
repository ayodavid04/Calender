import { describe, expect, it } from "vitest";
import { routineCopiesToAdd, staleRoutineCopies, streak, weekStart } from "./routines";
import { replan } from "./replan";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type AppState, type Routine, type Task } from "./types";

// Tuesday 6 Oct 2026, 7am
const NOW = new Date(2026, 9, 6, 7, 0);
const at = (time: string, day = "2026-10-06") => new Date(`${day}T${time}:00`);

const routine = (extra: Partial<Routine> = {}): Routine => ({
  id: "gym",
  title: "Gym",
  listId: null,
  duration: 60,
  freq: { type: "daily" },
  window: { start: "17:00", end: "21:00" },
  ideal: "18:00",
  priority: 2,
  active: true,
  createdAt: "2026-10-01T00:00:00Z",
  ...extra,
});

const state = (routines: Routine[], tasks: Task[] = []): AppState => ({
  tasks,
  lists: [],
  folders: [],
  settings: DEFAULT_SETTINGS,
  routines,
});


describe("routine copies", () => {
  it("puts a daily routine on each of the next 14 days at its ideal time", () => {
    const copies = routineCopiesToAdd(state([routine()]), NOW);
    expect(copies).toHaveLength(14);
    expect(copies[0]).toMatchObject({ day: "2026-10-06", time: "18:00", routineId: "gym", occurrence: "2026-10-06", kind: "flexible" });
  });

  it("uses the next free time in the window when the ideal time is taken", () => {
    const doctor = newTaskFor("doc", "Doctor", "2026-10-06", "17:30", 60, { kind: "fixed" });
    const [first] = routineCopiesToAdd(state([routine()], [doctor]), NOW);
    expect(first.time).toBe("18:30");
  });

  it("flags a copy when there's no room in the window", () => {
    const busy = newTaskFor("b", "Busy", "2026-10-06", "17:00", 240, { kind: "fixed" });
    const [first] = routineCopiesToAdd(state([routine()], [busy]), NOW);
    expect(first.issue).toBe("No free time in its window that day");
  });

  it("skips today once today's window has closed", () => {
    const copies = routineCopiesToAdd(state([routine()]), at("20:30"));
    expect(copies[0].day).toBe("2026-10-07");
  });

  it("only uses the chosen days", () => {
    const copies = routineCopiesToAdd(state([routine({ freq: { type: "days", days: [1, 3, 5] } })]), NOW);
    expect(copies.map((c) => c.day)).toEqual(["2026-10-07", "2026-10-09", "2026-10-12", "2026-10-14", "2026-10-16", "2026-10-19"]);
  });

  it("spreads an X-times-a-week routine across the week", () => {
    const r = routine({ id: "clean", title: "Clean room", freq: { type: "perWeek", times: 2 }, window: { start: "09:00", end: "21:00" }, ideal: null });
    const copies = routineCopiesToAdd(state([r]), at("07:00", "2026-10-05")); // Monday
    const thisWeek = copies.filter((c) => weekStart(c.day!) === "2026-10-05");
    expect(thisWeek.map((c) => c.day)).toEqual(["2026-10-06", "2026-10-10"]);
    expect(thisWeek.map((c) => c.occurrence)).toEqual(["2026-10-05#1", "2026-10-05#2"]);
  });

  it("doesn't add copies that already exist, done or not", () => {
    const first = routineCopiesToAdd(state([routine()]), NOW);
    first[0].status = "done";
    expect(routineCopiesToAdd(state([routine()], first), NOW)).toEqual([]);
  });

  it("removes future copies when a routine is paused", () => {
    const copies = routineCopiesToAdd(state([routine()]), NOW);
    expect(staleRoutineCopies(state([routine({ active: false })], copies), NOW)).toHaveLength(14);
  });
});

describe("routines and moving", () => {
  const r = routine();
  const copy = newTaskFor("g1", "Gym", "2026-10-06", "18:00", 60, { routineId: "gym", occurrence: "2026-10-06", priority: 2 });

  it("moves a routine within its window when an event lands on it", () => {
    const doctor = newTaskFor("doc", "Doctor", "2026-10-06", "18:00", 60, { kind: "fixed" });
    const res = replan({ tasks: [copy, doctor], lists: [], settings: DEFAULT_SETTINGS, routines: [r], now: NOW, trigger: { type: "clash", taskId: "doc" } });
    expect(res.moves).toEqual([expect.objectContaining({ taskId: "g1", to: { day: "2026-10-06", time: "19:00" } })]);
  });

  it("doesn't push a daily routine to another day", () => {
    const doctor = newTaskFor("doc", "Doctor", "2026-10-06", "17:00", 240, { kind: "fixed" });
    const res = replan({ tasks: [copy, doctor], lists: [], settings: DEFAULT_SETTINGS, routines: [r], now: NOW, trigger: { type: "clash", taskId: "doc" } });
    expect(res.moves).toEqual([]);
    expect(res.unplaced).toEqual([expect.objectContaining({ reason: "No room left in its window that day" })]);
  });

  it("lets an X-a-week routine move to another day that week", () => {
    const weekly = routine({ freq: { type: "perWeek", times: 2 } });
    const c = { ...copy, occurrence: "2026-10-05#1" };
    const doctor = newTaskFor("doc", "Doctor", "2026-10-06", "17:00", 240, { kind: "fixed" });
    const res = replan({ tasks: [c, doctor], lists: [], settings: DEFAULT_SETTINGS, routines: [weekly], now: NOW, trigger: { type: "clash", taskId: "doc" } });
    expect(res.moves[0].to).toEqual({ day: "2026-10-07", time: "17:00" });
  });
});

describe("find a time for me", () => {
  it("places a task with no time in the next free slot", () => {
    const t = newTaskFor("t", "Write proposal", null, null, 90, { deadline: "2026-10-08" });
    const meeting = newTaskFor("m", "Meeting", "2026-10-06", "09:00", 60, { kind: "fixed" });
    const res = replan({ tasks: [t, meeting], lists: [], settings: DEFAULT_SETTINGS, now: NOW, trigger: { type: "place", taskId: "t" } });
    expect(res.moves).toEqual([expect.objectContaining({ to: { day: "2026-10-06", time: "10:00" }, reason: "found a free slot" })]);
  });
});

describe("streak", () => {
  it("counts days in a row done, ignoring today if it's still to do", () => {
    const mk = (day: string, status: Task["status"]) => newTaskFor(day, "Gym", day, "18:00", 60, { routineId: "gym", occurrence: day, status });
    const tasks = [mk("2026-10-02", "wont"), mk("2026-10-03", "done"), mk("2026-10-04", "done"), mk("2026-10-05", "done"), mk("2026-10-06", "todo")];
    expect(streak(routine(), tasks, at("12:00"))).toBe(3);
  });
});

describe("locked routines and task blocks", () => {
  it("makes locked routine slots fixed, at their time, with the routine's steps", () => {
    const prep = routine({ id: "prep", title: "Trading prep", locked: true, ideal: "08:55", duration: 10, window: { start: "08:55", end: "09:05" }, checklist: ["News", "Levels"] });
    const busy = newTaskFor("b", "Something", "2026-10-06", "08:30", 60, { kind: "fixed" });
    const [first] = routineCopiesToAdd(state([prep], [busy]), NOW);
    expect(first).toMatchObject({ kind: "fixed", time: "08:55", issue: null });
    expect(first.checklist?.map((c) => c.text)).toEqual(["News", "Levels"]);
  });

  it("puts a found-a-time task inside its list's routine block first", () => {
    const building = routine({ id: "build", title: "Travinyx building", listId: "trav", holdsTasks: true });
    const block = newTaskFor("blk", "Travinyx building", "2026-10-06", "19:45", 60, { routineId: "build", occurrence: "2026-10-06", listId: "trav" });
    const todo = newTaskFor("t", "Fix mobile menu", null, null, 30, { listId: "trav" });
    const res = replan({ tasks: [block, todo], lists: [], settings: DEFAULT_SETTINGS, routines: [building], now: NOW, trigger: { type: "place", taskId: "t" } });
    expect(res.moves).toEqual([expect.objectContaining({ taskId: "t", to: { day: "2026-10-06", time: "19:45" }, reason: "in its routine block" })]);
  });

  it("doesn't move a list's to-dos out of their own block when the block is placed", () => {
    const building = routine({ id: "build", title: "Travinyx building", listId: "trav", holdsTasks: true });
    const block = newTaskFor("blk", "Travinyx building", "2026-10-06", "19:45", 60, { routineId: "build", occurrence: "2026-10-06", listId: "trav" });
    const todo = newTaskFor("t", "Fix mobile menu", "2026-10-06", "19:45", 30, { listId: "trav" });
    const res = replan({ tasks: [block, todo], lists: [], settings: DEFAULT_SETTINGS, routines: [building], now: NOW, trigger: { type: "clash", taskId: "blk" } });
    expect(res.moves).toEqual([]);
  });
});

describe("adding routines part way through the day", () => {
  it("doesn't create today's slot once its usual time has passed", () => {
    const morning = routine({ id: "am", title: "Morning routine", ideal: "08:00", window: { start: "06:00", end: "23:30" }, duration: 40 });
    const copies = routineCopiesToAdd(state([morning]), at("15:00"));
    expect(copies[0].day).toBe("2026-10-07");
  });
});
