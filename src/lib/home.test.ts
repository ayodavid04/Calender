import { describe, expect, it } from "vitest";
import { blocksOn, comingUp, freeGaps, gapCandidates, overdueSplit, splitDay } from "./home";
import { toDate } from "./dates";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type AppState } from "./types";

const TODAY = "2026-11-24";
const at = (time: string, day = TODAY) => toDate(day, time).getTime();
const state = (tasks: AppState["tasks"], projects: AppState["projects"] = []): AppState => ({ tasks, lists: [], folders: [], settings: DEFAULT_SETTINGS, projects });

describe("Home", () => {
  const day = state([
    newTaskFor("trade", "Trading", TODAY, "16:30", 45),
    newTaskFor("gym", "Gym C", TODAY, "17:30", 75),
    newTaskFor("dinner", "Dinner", TODAY, "19:00", 45),
    newTaskFor("read", "Reading", TODAY, "20:00", 30),
    newTaskFor("night", "Night check", TODAY, "22:30", 15),
    newTaskFor("bed", "Phone out", TODAY, "23:00", 10),
    newTaskFor("apps", "Job applications", TODAY, "08:30", 60),
    newTaskFor("ms", "MS 0.1 Run the setup script", TODAY, null, 10, { priority: 2 }),
  ]);

  it("splits the day into earlier, now and the rest", () => {
    const { earlier, current, rest } = splitDay(blocksOn(day, TODAY), at("16:35"));
    expect(earlier.map((b) => b.task.id)).toEqual(["apps"]);
    expect(current?.task.id).toBe("trade");
    expect(rest.map((b) => b.task.id)).toEqual(["gym", "dinner", "read", "night", "bed"]);
  });

  it("finds free time between blocks, but not after the last one", () => {
    const gaps = freeGaps(blocksOn(day, TODAY), at("16:35"));
    expect(gaps).toEqual([{ start: at("20:30"), end: at("22:30") }]);
  });

  it("counts the time from now to the next block when nothing is on", () => {
    const gaps = freeGaps(blocksOn(day, TODAY), at("15:00"));
    expect(gaps[0]).toEqual({ start: at("15:00"), end: at("16:30") });
  });

  it("suggests today's untimed to-dos for a gap first, then missed blocks", () => {
    const ids = gapCandidates(day, TODAY, at("16:35")).map((t) => t.id);
    expect(ids).toEqual(["ms", "apps"]);
  });

  it("splits overdue into what still matters and old blocks that come round again", () => {
    const s = state([
      newTaskFor("old-routine", "Breakfast", "2026-11-20", "09:30", 30, { routineId: "r1" }),
      newTaskFor("old-gym", "Gym B: pull", "2026-11-23", "08:15", 60, { priority: 3 }),
      newTaskFor("next-gym", "Gym B: pull", "2026-11-26", "08:15", 60, { priority: 3 }),
      newTaskFor("review", "75 Hard: week 1 review", "2026-11-22", "21:00", 30, { priority: 3 }),
      newTaskFor("due", "Send invoice", null, null, 15, { deadline: "2026-11-20" }),
    ]);
    const { matters, old } = overdueSplit(s, TODAY);
    expect(matters.map((t) => t.id).sort()).toEqual(["due", "review"]);
    expect(old.map((t) => t.id).sort()).toEqual(["old-gym", "old-routine"]);
  });

  it("lists appointments, deadlines, countdowns and project due dates in the next week, not today", () => {
    const s = state(
      [
        newTaskFor("iv", "Interview", "2026-12-01", "14:00", 60, { kind: "fixed", countdown: true }),
        newTaskFor("sc", "SC answer", "2026-11-25", "10:00", 15, { kind: "fixed" }),
        newTaskFor("today", "Today's event", TODAY, "18:00", 30, { kind: "fixed" }),
        newTaskFor("routine", "Breakfast", "2026-11-25", "09:30", 30, { kind: "fixed", routineId: "r" }),
        newTaskFor("far", "Far away", "2026-12-20", "10:00", 30, { kind: "fixed" }),
      ],
      [{ id: "p1", clientId: null, name: "Merseyside", notes: "", status: "active", start: null, due: "2026-12-01", listId: null, features: [], log: [], createdAt: "" }],
    );
    const c = comingUp(s, TODAY);
    expect(c.map((x) => `${x.kind}:${x.key}`)).toEqual(["event:sc", "countdown:iv", "project:p:p1"]);
  });
});

describe("Priorities", () => {
  it("leaves out routine slots and sessions planned on several days, keeps one-off to-dos and appointments", async () => {
    const { scheduleBlockIds } = await import("./home");
    const s = state([
      newTaskFor("r", "Lunch", TODAY, "12:00", 30, { routineId: "lunch" }),
      newTaskFor("g1", "Gym B: pull", "2026-11-26", "08:15", 60),
      newTaskFor("g2", "Gym B: pull", "2026-11-30", "08:15", 60),
      newTaskFor("iv", "Interview", "2026-12-01", "14:00", 60, { kind: "fixed" }),
      newTaskFor("todo", "AW 1.1 Write 5 questions", null, null, 30),
    ]);
    expect([...scheduleBlockIds(s)].sort()).toEqual(["g1", "g2", "r"]);
  });
});
