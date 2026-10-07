import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "./quickAdd";
import type { List } from "./types";

// Tuesday 6 Oct 2026, 10:00 local
const NOW = new Date(2026, 9, 6, 10, 0);
const lists: List[] = [
  { id: "trav", name: "Travinyx", color: "#000", folderId: null, order: 0 },
  { id: "pers", name: "Personal", color: "#000", folderId: null, order: 1 },
];
const parse = (s: string) => parseQuickAdd(s, lists, NOW);

describe("parseQuickAdd", () => {
  it("reads date, time, tag, priority and list", () => {
    const p = parse("Call Kaycey tomorrow 3pm #calls !high ~trav");
    expect(p).toMatchObject({
      title: "Call Kaycey",
      day: "2026-10-07",
      time: "15:00",
      tags: ["calls"],
      priority: 3,
      listId: "trav",
    });
  });

  it("reads durations", () => {
    expect(parse("Make 50 cold calls tomorrow 10am for 2h")).toMatchObject({
      title: "Make 50 cold calls",
      time: "10:00",
      duration: 120,
    });
    expect(parse("Call 40 businesses tomorrow 10am for 1h30")).toMatchObject({
      title: "Call 40 businesses",
      duration: 90,
    });
    expect(parse("Gym 90m")).toMatchObject({ title: "Gym", duration: 90, day: null });
  });

  it("reads a time range as a duration", () => {
    expect(parse("Meeting tomorrow 2-3pm")).toMatchObject({ title: "Meeting", time: "14:00", duration: 60 });
  });

  it("marks fixed appointments", () => {
    expect(parse("Dentist friday 2pm @fixed")).toMatchObject({
      title: "Dentist",
      day: "2026-10-09",
      time: "14:00",
      kind: "fixed",
    });
  });

  it("reads deadlines separately from the day", () => {
    expect(parse("Finish site by Friday")).toMatchObject({ title: "Finish site", deadline: "2026-10-09", day: null });
  });

  it("keeps a date without a time as a date only", () => {
    expect(parse("Buy milk tomorrow")).toMatchObject({ title: "Buy milk", day: "2026-10-07", time: null });
  });

  it("leaves plain text and unknown lists alone", () => {
    expect(parse("Clean room")).toMatchObject({ title: "Clean room", day: null, time: null, duration: null });
    expect(parse("Ask about ~nothing").title).toBe("Ask about ~nothing");
  });
});
