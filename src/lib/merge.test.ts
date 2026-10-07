import { describe, expect, it } from "vitest";
import { merge, sameState } from "./merge";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type AppState, type Task } from "./types";

const NOW = Date.parse("2026-10-06T12:00:00Z");
const state = (tasks: Task[], extra: Partial<AppState> = {}): AppState => ({
  tasks,
  lists: [],
  folders: [],
  settings: DEFAULT_SETTINGS,
  ...extra,
});
const task = (id: string, title: string, updatedAt: string) =>
  newTaskFor(id, title, null, null, 30, { updatedAt });

describe("merge", () => {
  it("keeps tasks added on either device", () => {
    const m = merge(state([task("a", "Phone task", "2026-10-06T10:00:00Z")]), state([task("b", "Laptop task", "2026-10-06T10:00:00Z")]), NOW);
    expect(m.tasks.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });

  it("keeps the newest edit of the same task", () => {
    const m = merge(state([task("a", "Old", "2026-10-06T10:00:00Z")]), state([task("a", "New", "2026-10-06T11:00:00Z")]), NOW);
    expect(m.tasks[0].title).toBe("New");
  });

  it("makes a delete stick unless the task was edited after it", () => {
    const deleted = { a: "2026-10-06T10:30:00Z", b: "2026-10-06T10:30:00Z" };
    const m = merge(
      state([], { deleted }),
      state([task("a", "Edited before delete", "2026-10-06T10:00:00Z"), task("b", "Edited after delete", "2026-10-06T11:00:00Z")]),
      NOW,
    );
    expect(m.tasks.map((t) => t.id)).toEqual(["b"]);
  });

  it("takes lists and settings from whichever side changed them last", () => {
    const older = state([], { metaUpdatedAt: "2026-10-06T09:00:00Z", lists: [{ id: "l1", name: "Old", color: "#000", folderId: null, order: 0 }] });
    const newer = state([], { metaUpdatedAt: "2026-10-06T10:00:00Z", lists: [{ id: "l1", name: "New", color: "#000", folderId: null, order: 0 }] });
    expect(merge(older, newer, NOW).lists[0].name).toBe("New");
    expect(merge(newer, older, NOW).lists[0].name).toBe("New");
  });

  it("forgets deletes older than 30 days", () => {
    const m = merge(state([], { deleted: { x: "2026-08-01T00:00:00Z" } }), state([]), NOW);
    expect(m.deleted).toEqual({});
  });

  it("detects when nothing changed", () => {
    const a = state([task("a", "A", "2026-10-06T10:00:00Z"), task("b", "B", "2026-10-06T10:00:00Z")]);
    const b = state([...a.tasks].reverse());
    expect(sameState(merge(a, b, NOW), a)).toBe(true);
  });
});
