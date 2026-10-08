import { describe, expect, it } from "vitest";
import { advance, focusStats, minutesSoFar, type FocusTimer } from "./focus";
import { newTaskFor } from "./testUtils";
import { DEFAULT_SETTINGS, type AppState } from "./types";

const MIN = 60000;
const timer = (over: Partial<FocusTimer> = {}): FocusTimer => ({
  taskId: "t",
  title: "Write proposal",
  phase: "focus",
  endsAt: 25 * MIN,
  leftMs: null,
  phaseStartedAt: 0,
  focusMin: 25,
  breakMin: 5,
  ...over,
});

describe("Pomodoro", () => {
  it("keeps going until the focus time is up", () => {
    expect(advance(timer(), 10 * MIN)).toMatchObject({ logMinutes: 0, ended: null });
  });

  it("logs the session and starts the break when focus ends", () => {
    const a = advance(timer(), 25 * MIN + 1000);
    expect(a.logMinutes).toBe(25);
    expect(a.ended).toBe("focus");
    expect(a.timer).toMatchObject({ phase: "break", endsAt: 30 * MIN });
  });

  it("catches up after the phone was locked through focus and break", () => {
    expect(advance(timer(), 60 * MIN)).toEqual({ timer: null, logMinutes: 25, ended: "break" });
  });

  it("logs whole minutes when stopped early, and nothing from a break", () => {
    expect(minutesSoFar(timer(), 12 * MIN + 30000)).toBe(12);
    expect(minutesSoFar(timer({ phase: "break" }), 12 * MIN)).toBe(0);
    expect(minutesSoFar(timer({ endsAt: null, leftMs: 20 * MIN }), 0)).toBe(5);
  });

  it("adds up focus time for today and the last 7 days, by list and task", () => {
    const state: AppState = {
      tasks: [
        newTaskFor("a", "Proposal", null, null, 30, { listId: "trav", focus: [{ day: "2026-10-08", minutes: 25 }, { day: "2026-10-05", minutes: 50 }] }),
        newTaskFor("b", "Backtest", null, null, 30, { listId: "trade", focus: [{ day: "2026-09-20", minutes: 25 }, { day: "2026-10-08", minutes: 10 }] }),
      ],
      lists: [
        { id: "trav", name: "Travinyx", color: "#2f5bd8", folderId: null, order: 0 },
        { id: "trade", name: "Trading", color: "#c4622d", folderId: null, order: 1 },
      ],
      folders: [],
      settings: DEFAULT_SETTINGS,
    };
    const s = focusStats(state, "2026-10-08");
    expect(s.today).toBe(35);
    expect(s.week).toBe(85);
    expect(s.byList.map((l) => [l.name, l.minutes])).toEqual([["Travinyx", 75], ["Trading", 10]]);
    expect(s.byTask[0]).toMatchObject({ title: "Proposal", minutes: 75 });
  });
});
