import { describe, expect, it } from "vitest";
import { columnOf, doneSoFar, moveToColumn, progress } from "./projects";
import { newTaskFor } from "./testUtils";
import type { Project } from "./types";

const t = (id: string, extra = {}) => newTaskFor(id, id, null, null, 30, { projectId: "p", ...extra });
const project: Project = {
  id: "p", clientId: null, name: "Site", notes: "", status: "active", start: null, due: null, listId: null, features: [], log: [], createdAt: "2026-10-01T00:00:00Z",
};

describe("project progress", () => {
  it("counts done out of everything except Won't Do", () => {
    expect(progress([t("a", { status: "done" }), t("b"), t("c", { status: "wont" })])).toEqual({ done: 1, total: 2, pct: 50 });
    expect(progress([])).toEqual({ done: 0, total: 0, pct: 0 });
  });
});

describe("board columns", () => {
  it("puts started tasks in Doing and keeps Won't Do off the board", () => {
    expect(columnOf(t("a"))).toBe("todo");
    expect(columnOf(t("a", { doing: true }))).toBe("doing");
    expect(columnOf(t("a", { status: "done", doing: true }))).toBe("done");
    expect(columnOf(t("a", { status: "wont" }))).toBeNull();
  });

  it("moving to Done closes the task; moving back reopens it", () => {
    const now = "2026-10-30T10:00:00.000Z";
    expect(moveToColumn(t("a", { doing: true }), "done", now)).toEqual({ status: "done", closedAt: now, doing: null });
    expect(moveToColumn(t("a", { status: "done", closedAt: now }), "doing")).toEqual({ status: "todo", closedAt: null, doing: true });
    expect(moveToColumn(t("a", { doing: true }), "todo")).toEqual({ status: "todo", closedAt: null, doing: null });
  });
});

describe("done so far", () => {
  it("mixes finished tasks and notes, newest first", () => {
    const lines = doneSoFar(
      { ...project, log: [{ id: "n", at: "2026-10-20T12:00:00Z", text: "Call, he picked the dark look" }] },
      [t("site", { status: "done", closedAt: "2026-10-28T09:00:00Z" }), t("open"), t("mockup", { status: "done", closedAt: "2026-10-08T09:00:00Z" })],
    );
    expect(lines.map((l) => l.id)).toEqual(["site", "n", "mockup"]);
    expect(lines[1].kind).toBe("note");
  });
});
