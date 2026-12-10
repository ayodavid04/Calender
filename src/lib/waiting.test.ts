import { describe, expect, it } from "vitest";
import { buildTimeline, describeChange, pastDeadline } from "./historyCore";
import { buildMatrix } from "./matrix";
import { nextUp } from "./projects";
import { replan } from "./replan";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type AppState, type Task } from "./types";
import { chaseDay, chaseId, tidyWaiting, waitingGroups, waitingHint } from "./waiting";

const state = (tasks: Task[]): AppState => ({ tasks, lists: [], folders: [], settings: DEFAULT_SETTINGS, projects: [], clients: [] });
const onNestor = (id: string, since: string, extra: Partial<Task> = {}) =>
  newTaskFor(id, `Kash ${id}`, null, null, 30, { waiting: { on: "person", who: "Nestor", since, chaseDays: 5 }, ...extra });

describe("waiting", () => {
  it("groups people by name, longest wait first, and lists yes items", () => {
    const s = state([
      onNestor("a", "2026-10-30T21:45:00.000Z"),
      onNestor("b", "2026-11-20T10:00:00.000Z", { waiting: { on: "person", who: " nestor", since: "2026-11-20T10:00:00.000Z" } }),
      newTaskFor("c", "Logo", null, null, 30, { waiting: { on: "person", who: "Gaz", since: "2026-12-09T10:00:00.000Z" } }),
      newTaskFor("d", "Put 3 jobs in Friday's block", null, null, 30, { waiting: { on: "me", since: "2026-12-10T08:05:00.000Z", from: "Claude" } }),
      newTaskFor("e", "Done one", null, null, 30, { status: "done", waiting: { on: "me", since: "2026-12-10T08:05:00.000Z" } }),
    ]);
    const g = waitingGroups(s, "2026-12-10");
    expect(g.people.map((p) => [p.who, p.tasks.length, p.days])).toEqual([
      ["Nestor", 2, 41],
      ["Gaz", 1, 1],
    ]);
    expect(g.yes.map((t) => t.id)).toEqual(["d"]);
  });

  it("chases on the right day, once per person, with the same id on every device", () => {
    const s = state([onNestor("a", "2026-12-05T09:00:00.000Z"), onNestor("b", "2026-12-06T09:00:00.000Z")]);
    expect(chaseDay(s.tasks[0].waiting!)).toBe("2026-12-10");
    const due = tidyWaiting(s, "2026-12-10", "2026-12-10T09:00:00.000Z");
    expect(due.chases).toHaveLength(1);
    expect(due.chases[0].covers).toEqual(["a"]);
    expect(due.chases[0].task.id).toBe(chaseId("Nestor", "2026-12-10"));
    expect(due.chases[0].task.title).toBe("Chase Nestor");
    // Already made today (on this or another device): nothing new.
    const again = tidyWaiting(state([...s.tasks, due.chases[0].task]), "2026-12-10", "2026-12-10T10:00:00.000Z");
    expect(again.chases).toHaveLength(0);
  });

  it("stops waiting when the task it waits for is done or gone", () => {
    const s = state([
      newTaskFor("blocker", "Logo approved", null, null, 30, { status: "done" }),
      newTaskFor("x", "Build the header", null, null, 30, { waiting: { on: "task", taskId: "blocker", since: "2026-12-01T00:00:00.000Z" } }),
      newTaskFor("y", "Other", null, null, 30, { waiting: { on: "task", taskId: "gone", since: "2026-12-01T00:00:00.000Z" } }),
      newTaskFor("z", "Still blocked", null, null, 30, { waiting: { on: "task", taskId: "x", since: "2026-12-01T00:00:00.000Z" } }),
    ]);
    expect(tidyWaiting(s, "2026-12-10", "2026-12-10T09:00:00.000Z").release).toEqual(["x", "y"]);
  });

  it("keeps waiting tasks out of Priorities, next steps and auto-move", () => {
    const w = onNestor("a", "2026-12-01T00:00:00.000Z", { priority: 3, deadline: "2026-12-09", projectId: "p" });
    const free = newTaskFor("b", "Free one", null, null, 30, { priority: 1, projectId: "p" });
    expect(Object.values(buildMatrix(state([w, free]), "2026-12-10")).flat().map((t) => t.id)).toEqual(["b"]);
    expect(nextUp([w, free])?.id).toBe("b");
    const r = replan({ tasks: [w], lists: [], settings: DEFAULT_SETTINGS, now: new Date("2026-12-10T09:00:00"), trigger: { type: "place", taskId: "a" } });
    expect(r.moves).toHaveLength(0);
  });

  it("explains itself under the box", () => {
    const w = { on: "person" as const, who: "Nestor", since: "2026-12-10T15:58:00", chaseDays: 5 };
    expect(waitingHint(w, "2026-12-10")).toBe('Waiting since today. Auto-move leaves it alone. On 15 Dec it comes back as "Chase Nestor".');
  });
});

describe("history", () => {
  const ctx = state([]);
  it("says why a task moved", () => {
    const before = newTaskFor("t", "Find a therapist", "2026-11-16", "16:00", 60);
    const after = { ...before, time: "18:00" };
    expect(describeChange(before, after, ctx, "because of Gym").map((x) => x.text)).toEqual(["Moved from Mon 16 Nov, 4pm to Mon 16 Nov, 6pm, because of Gym."]);
  });

  it("writes an Added line, but not for routine copies", () => {
    const t = newTaskFor("t", "Call Nestor", null, null, 30, { priority: 3, deadline: "2026-12-12" });
    expect(describeChange(undefined, t, ctx)[0]).toEqual({ text: "Added to Inbox. High priority, no time set, deadline Sat 12 Dec.", tag: "added" });
    expect(describeChange(undefined, { ...t, routineId: "r" }, ctx)).toEqual([]);
  });

  it("records waiting and leaves notes edits out", () => {
    const t = newTaskFor("t", "Agreement", "2026-12-11", "10:00", 30);
    const waiting = { ...t, day: null, time: null, waiting: { on: "person" as const, who: "Nestor", since: "x", chaseDays: 5 } };
    expect(describeChange(t, waiting, ctx).map((x) => x.text)).toEqual([
      "Taken off the calendar while it waits.",
      "Set to Waiting on Nestor, chase after 5 days.",
    ]);
    expect(describeChange(t, { ...t, notes: "more" }, ctx)).toEqual([]);
  });

  it("shows long quiet spells and the past-deadline nudge", () => {
    const t = newTaskFor("t", "Agreement", null, null, 30, { createdAt: "2026-10-30T21:45:00.000Z", deadline: "2026-11-16" });
    const items = buildTimeline(t, [{ id: "1", taskId: "t", at: "2026-12-10T15:58:00.000Z", who: "You", text: "Set to Waiting on Nestor." }], new Date("2026-12-10T16:00:00"));
    expect(items.map((i) => (i.type === "gap" ? `gap ${i.days}` : i.event.text))).toEqual(["Added.", "gap 41", "Set to Waiting on Nestor."]);
    expect(pastDeadline(t, new Date("2026-12-10T16:00:00"))).toBe(24);
  });
});
