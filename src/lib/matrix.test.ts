import { describe, expect, it } from "vitest";
import { boxOf, buildMatrix, moveToBox } from "./matrix";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type AppState } from "./types";

const TODAY = "2026-10-08";
const state = (tasks: AppState["tasks"]): AppState => ({ tasks, lists: [], folders: [], settings: DEFAULT_SETTINGS });

describe("Eisenhower matrix", () => {
  it("sorts by itself: important = medium or high, urgent = due within two days", () => {
    expect(boxOf(newTaskFor("a", "Send proposal", TODAY, null, 30, { priority: 3 }), TODAY)).toBe("do");
    expect(boxOf(newTaskFor("b", "Write case study", "2026-10-20", null, 60, { priority: 2 }), TODAY)).toBe("plan");
    expect(boxOf(newTaskFor("c", "Reply to DM", "2026-10-09", null, 5, { priority: 1 }), TODAY)).toBe("quick");
    expect(boxOf(newTaskFor("d", "Tidy desk", null, null, 15, { priority: 0 }), TODAY)).toBe("later");
  });

  it("counts a near deadline as urgent even when the planned day is later", () => {
    expect(boxOf(newTaskFor("a", "Invoice", "2026-10-15", null, 30, { priority: 3, deadline: "2026-10-09" }), TODAY)).toBe("do");
  });

  it("includes today's routine slots but not other days', most important first", () => {
    const m = buildMatrix(
      state([
        newTaskFor("r1", "Cold calls", TODAY, "10:00", 55, { priority: 3, routineId: "calls", occurrence: TODAY }),
        newTaskFor("r2", "Cold calls", "2026-10-09", "10:00", 55, { priority: 3, routineId: "calls", occurrence: "2026-10-09" }),
        newTaskFor("t1", "Email accountant", TODAY, null, 15, { priority: 2 }),
        newTaskFor("x", "Done already", TODAY, null, 15, { priority: 3, status: "done" }),
        newTaskFor("l", "Lunch", TODAY, "12:50", 40, { priority: 0, routineId: "lunch", occurrence: TODAY }),
      ]),
      TODAY,
    );
    expect(m.do.map((t) => t.id)).toEqual(["r1", "t1"]);
    expect([...m.plan, ...m.quick, ...m.later]).toEqual([]);
  });

  it("filters to one list", () => {
    const m = buildMatrix(
      state([
        newTaskFor("a", "Trading journal", TODAY, null, 15, { priority: 2, listId: "trading" }),
        newTaskFor("b", "Site fix", TODAY, null, 15, { priority: 2, listId: "travinyx" }),
      ]),
      TODAY,
      "trading",
    );
    expect(m.do.map((t) => t.id)).toEqual(["a"]);
  });

  it("moving between boxes changes priority or pins urgency, and moving back unpins it", () => {
    const t = newTaskFor("a", "Case study", "2026-10-20", null, 60, { priority: 1 });
    const toDo = moveToBox(t, "do", TODAY);
    expect(toDo).toEqual({ priority: 2, urgent: true });
    const moved = { ...t, ...toDo };
    expect(boxOf(moved, TODAY)).toBe("do");
    expect(moveToBox(moved, "plan", TODAY)).toEqual({ urgent: null });
  });
});
