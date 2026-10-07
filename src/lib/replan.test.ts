import { describe, expect, it } from "vitest";
import { replan, type Trigger } from "./replan";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type List, type Settings, type Task } from "./types";

// Tuesday 6 Oct 2026. Working hours 9am to 9pm.
const settings: Settings = { ...DEFAULT_SETTINGS, dayStart: "09:00", dayEnd: "21:00" };
const at = (time: string, day = "2026-10-06") => new Date(`${day}T${time}:00`);
const TODAY = "2026-10-06";
const TOMORROW = "2026-10-07";

const trading: List = { id: "trading", name: "Trading", color: "#000", folderId: null, order: 0, hours: { start: "08:00", end: "10:00", days: [1, 2, 3, 4, 5] } };
const lists = [trading];

function run(tasks: Task[], now: Date, trigger: Trigger) {
  return replan({ tasks, lists, settings, now, trigger });
}

describe("replan: clashes", () => {
  it("moves a flexible task out from under a new fixed appointment", () => {
    const calls = newTaskFor("calls", "Cold calls", TODAY, "14:00", 120);
    const doctor = newTaskFor("doc", "Doctor", TODAY, "14:30", 60, { kind: "fixed" });
    const r = run([calls, doctor], at("10:00"), { type: "clash", taskId: "doc" });
    expect(r.moves).toEqual([
      expect.objectContaining({ taskId: "calls", to: { day: TODAY, time: "15:30" }, reason: "because of Doctor" }),
    ]);
    expect(r.unplaced).toEqual([]);
  });

  it("never moves a fixed task, even when a flexible one is put on top of it", () => {
    const doctor = newTaskFor("doc", "Doctor", TODAY, "14:00", 60, { kind: "fixed" });
    const calls = newTaskFor("calls", "Cold calls", TODAY, "14:00", 60);
    const r = run([doctor, calls], at("10:00"), { type: "clash", taskId: "calls" });
    expect(r.moves).toEqual([]);
  });

  it("moves the flexible task underneath when another one is placed on it", () => {
    const a = newTaskFor("a", "Write post", TODAY, "11:00", 60);
    const b = newTaskFor("b", "Emails", TODAY, "11:00", 30);
    const r = run([a, b], at("10:00"), { type: "clash", taskId: "a" });
    expect(r.moves).toEqual([expect.objectContaining({ taskId: "b", to: { day: TODAY, time: "12:00" } })]);
  });

  it("leaves tasks in the past alone", () => {
    const calls = newTaskFor("calls", "Cold calls", TODAY, "09:00", 60);
    const doctor = newTaskFor("doc", "Doctor", TODAY, "09:00", 60, { kind: "fixed" });
    const r = run([calls, doctor], at("12:00"), { type: "clash", taskId: "doc" });
    expect(r.moves).toEqual([]);
  });

  it("ignores done tasks when looking for space", () => {
    const calls = newTaskFor("calls", "Cold calls", TODAY, "14:00", 60);
    const doctor = newTaskFor("doc", "Doctor", TODAY, "14:00", 60, { kind: "fixed" });
    const done = newTaskFor("done", "Old thing", TODAY, "15:00", 60, { status: "done" });
    const r = run([calls, doctor, done], at("10:00"), { type: "clash", taskId: "doc" });
    expect(r.moves[0].to).toEqual({ day: TODAY, time: "15:00" });
  });
});

describe("replan: missed tasks", () => {
  it("moves a missed task to the next free slot from now", () => {
    const t = newTaskFor("t", "Invoice", TODAY, "10:00", 60);
    const r = run([t], at("11:07"), { type: "missed", taskId: "t" });
    expect(r.moves).toEqual([
      expect.objectContaining({ to: { day: TODAY, time: "11:15" }, reason: "because you didn't get to it" }),
    ]);
  });

  it("skips over things already in the calendar", () => {
    const t = newTaskFor("t", "Invoice", TODAY, "10:00", 60);
    const lunch = newTaskFor("lunch", "Lunch", TODAY, "11:00", 60, { kind: "fixed" });
    const r = run([t, lunch], at("11:00"), { type: "missed", taskId: "t" });
    expect(r.moves[0].to).toEqual({ day: TODAY, time: "12:00" });
  });

  it("only uses the list's working hours", () => {
    const t = newTaskFor("t", "Trade prep", TODAY, "08:00", 60, { listId: "trading" });
    const r = run([t], at("10:30"), { type: "missed", taskId: "t" });
    expect(r.moves[0].to).toEqual({ day: TOMORROW, time: "08:00" });
  });

  it("skips days the list doesn't work", () => {
    const friday = "2026-10-09";
    const t = newTaskFor("t", "Trade prep", friday, "08:00", 60, { listId: "trading" });
    const r = run([t], at("11:00", friday), { type: "missed", taskId: "t" });
    expect(r.moves[0].to).toEqual({ day: "2026-10-12", time: "08:00" }); // Monday
  });

  it("goes to tomorrow when today is full", () => {
    const t = newTaskFor("t", "Invoice", TODAY, "10:00", 60);
    const r = run([t], at("20:30"), { type: "missed", taskId: "t" });
    expect(r.moves[0].to).toEqual({ day: TOMORROW, time: "09:00" });
  });

  it("never moves a fixed task", () => {
    const t = newTaskFor("t", "Dentist", TODAY, "10:00", 60, { kind: "fixed" });
    expect(run([t], at("11:00"), { type: "missed", taskId: "t" }).moves).toEqual([]);
  });
});

describe("replan: deadlines and priority", () => {
  // Today from 17:00 is filled except one free hour at 20:00.
  const evening = (extra: Partial<Task> = {}) => [
    newTaskFor("f1", "Meeting", TODAY, "17:00", 180, { kind: "fixed" }),
    newTaskFor("low", "Tidy desk", TODAY, "20:00", 60, { priority: 1, ...extra }),
  ];

  it("pushes out a lower priority task to meet a deadline", () => {
    const urgent = newTaskFor("u", "Send proposal", TODAY, "10:00", 60, { priority: 3, deadline: TODAY });
    const r = run([urgent, ...evening()], at("17:00"), { type: "missed", taskId: "u" });
    const byId = Object.fromEntries(r.moves.map((m) => [m.taskId, m]));
    expect(byId.u.to).toEqual({ day: TODAY, time: "20:00" });
    expect(byId.low).toMatchObject({ to: { day: TOMORROW, time: "09:00" }, reason: "to make room for Send proposal" });
    expect(r.unplaced).toEqual([]);
  });

  it("pushes out a less important task to stay on the same day, even with no deadline", () => {
    const calls = newTaskFor("calls", "Cold calls", TODAY, "19:00", 30, { priority: 3 });
    const doctor = newTaskFor("doc", "Doctor", TODAY, "20:00", 30, { kind: "fixed" });
    const emails = newTaskFor("emails", "Emails", TODAY, "20:30", 30, { priority: 0 });
    const r = run([calls, doctor, emails], at("19:45"), { type: "missed", taskId: "calls" });
    const byId = Object.fromEntries(r.moves.map((m) => [m.taskId, m]));
    expect(byId.calls.to).toEqual({ day: TODAY, time: "20:30" });
    expect(byId.emails).toMatchObject({ to: { day: TOMORROW, time: "09:00" }, reason: "to make room for Cold calls" });
  });

  it("doesn't push out an equally important task, it waits for a free gap", () => {
    const calls = newTaskFor("calls", "Cold calls", TODAY, "19:00", 30, { priority: 2 });
    const doctor = newTaskFor("doc", "Doctor", TODAY, "20:00", 30, { kind: "fixed" });
    const emails = newTaskFor("emails", "Emails", TODAY, "20:30", 30, { priority: 2 });
    const r = run([calls, doctor, emails], at("19:45"), { type: "missed", taskId: "calls" });
    expect(r.moves).toEqual([expect.objectContaining({ taskId: "calls", to: { day: TOMORROW, time: "09:00" } })]);
  });

  it("doesn't shuffle less important tasks for a slot later the same day", () => {
    const calls = newTaskFor("calls", "Cold calls", TODAY, "10:00", 60, { priority: 3 });
    const emails = newTaskFor("emails", "Emails", TODAY, "11:15", 30, { priority: 0 });
    const r = run([calls, emails], at("11:00"), { type: "missed", taskId: "calls" });
    expect(r.moves).toEqual([expect.objectContaining({ taskId: "calls", to: { day: TODAY, time: "11:45" } })]);
  });

  it("never pushes out something more important", () => {
    const urgent = newTaskFor("u", "Send proposal", TODAY, "10:00", 60, { priority: 1, deadline: TODAY });
    const r = run([urgent, ...evening({ priority: 3 })], at("17:00"), { type: "missed", taskId: "u" });
    expect(r.moves).toEqual([]);
    expect(r.unplaced).toEqual([
      expect.objectContaining({ taskId: "u", reason: "No free time before its deadline (Today)" }),
    ]);
  });

  it("ignores a deadline that has already passed and finds the soonest slot", () => {
    const t = newTaskFor("t", "Late thing", TODAY, "10:00", 60, { deadline: "2026-10-05" });
    const r = run([t], at("11:00"), { type: "missed", taskId: "t" });
    expect(r.moves[0].to).toEqual({ day: TODAY, time: "11:00" });
  });

  it("reports a task too long for its working hours", () => {
    const t = newTaskFor("t", "Deep research", TODAY, "08:00", 180, { listId: "trading" });
    const r = run([t], at("09:00"), { type: "missed", taskId: "t" });
    expect(r.unplaced).toEqual([expect.objectContaining({ reason: "It's longer than its working hours" })]);
  });
});
