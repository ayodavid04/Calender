import { describe, expect, it } from "vitest";
import { newTaskFor } from "../lib/testUtils";
import { DEFAULT_SETTINGS, type AppState } from "../lib/types";
import { localNow, taskFromText, widgetData } from "./widget";

const iso = (d: string, t: string) => `${d}T${t}:00Z`;
const state = (tasks: AppState["tasks"]): AppState => ({
  tasks,
  lists: [{ id: "trav", name: "Travinyx", color: "#2f5bd8", folderId: null, order: 0 }],
  folders: [],
  settings: DEFAULT_SETTINGS,
});

describe("home screen widget", () => {
  const day = "2026-10-08";
  const calls = newTaskFor("c", "Cold Calls 1b", day, "11:05", 55, { listId: "trav", kind: "fixed" });
  const walk = newTaskFor("w", "Break (walk)", day, "12:00", 20);
  const follow = newTaskFor("f", "Follow-ups", day, "12:20", 30, { listId: "trav" });
  const done = newTaskFor("d", "Already done", day, "11:30", 15, { status: "done" });

  it("shows what's on now, the next three, and when to refresh", () => {
    const w = widgetData(state([follow, calls, walk, done]), day, "11:20", iso);
    expect(w.now).toMatchObject({ title: "Cold Calls 1b", start: "11:05", end: "12:00", list: "Travinyx", locked: true });
    expect(w.next.map((x) => x.title)).toEqual(["Break (walk)", "Follow-ups"]);
    expect(w.left).toBe(3);
    expect(w.refreshAt).toBe("2026-10-08T12:00:00Z");
  });

  it("looks into tomorrow when today is finished", () => {
    const tomorrow = newTaskFor("m", "Morning routine", "2026-10-09", "08:00", 40);
    const w = widgetData(state([calls, tomorrow]), day, "22:00", iso);
    expect(w.now).toBeNull();
    expect(w.next.map((x) => [x.title, x.day])).toEqual([["Morning routine", "2026-10-09"]]);
    expect(w.left).toBe(0);
  });

  it("reads the time in London, not the server's clock", () => {
    // 13:30 UTC in October is 14:30 in London.
    expect(localNow("Europe/London", Date.parse("2026-10-08T13:30:00Z"))).toEqual({ day: "2026-10-08", time: "14:30" });
  });

  it("turns typed text into a task the same way the add box does", () => {
    const t = taskFromText("Call Gaz tomorrow 3pm ~trav !high", state([]), new Date(2026, 9, 8, 14, 30), "id1", "2026-10-08T13:30:00Z");
    expect(t).toMatchObject({ title: "Call Gaz", day: "2026-10-09", time: "15:00", listId: "trav", priority: 3, status: "todo" });
  });
});
