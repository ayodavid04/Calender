import { describe, expect, it } from "vitest";
import { dueNotifications, localToUtc } from "./reminders";
import { newTaskFor } from "../lib/testUtils";
import { DEFAULT_SETTINGS, type AppState, type Task } from "../lib/types";

const state = (tasks: Task[], settings = {}): AppState => ({
  tasks,
  lists: [{ id: "trav", name: "Travinyx", color: "#000", folderId: null, order: 0 }],
  folders: [],
  settings: { ...DEFAULT_SETTINGS, ...settings },
});
const london = (iso: string) => localToUtc(iso.slice(0, 10), iso.slice(11, 16), "Europe/London");

describe("localToUtc", () => {
  it("handles British Summer Time and winter time", () => {
    expect(new Date(localToUtc("2026-10-06", "14:00", "Europe/London")).toISOString()).toBe("2026-10-06T13:00:00.000Z");
    expect(new Date(localToUtc("2026-12-01", "14:00", "Europe/London")).toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });
});

describe("dueNotifications", () => {
  const calls = newTaskFor("calls", "Cold calls", "2026-10-06", "14:00", 120, { listId: "trav" });

  it("sends the 1 hour, 30, 15 and 5 minute reminders at the right moments", () => {
    const at = (time: string) => dueNotifications(state([calls]), london(`2026-10-06T${time}`)).map((n) => n.title);
    expect(at("13:00")).toEqual(["Cold calls in 1 hour"]);
    expect(at("13:30")).toEqual(["Cold calls in 30 min"]);
    expect(at("13:45")).toEqual(["Cold calls in 15 min"]);
    expect(at("13:55")).toEqual(["Cold calls in 5 min"]);
    expect(at("13:20")).toEqual([]);
  });

  it("describes when it is", () => {
    const [n] = dueNotifications(state([calls]), london("2026-10-06T13:45"));
    expect(n.body).toBe("2pm to 4pm · Travinyx");
  });

  it("asks 'did you do it?' when a flexible task ends, then follows up", () => {
    const at = (time: string) => dueNotifications(state([calls]), london(`2026-10-06T${time}`));
    expect(at("16:00").map((n) => n.title)).toEqual(["Did you do Cold calls?"]);
    expect(at("16:00")[0].url).toBe("/?checkin=calls");
    expect(at("16:15").map((n) => n.title)).toEqual(["Still need an answer: Cold calls"]);
    expect(at("16:45").map((n) => n.title)).toEqual(["Still need an answer: Cold calls"]);
    expect(at("17:00")).toEqual([]); // only 3 follow-ups
  });

  it("doesn't ask about fixed appointments, or anything already done", () => {
    const doctor = newTaskFor("doc", "Doctor", "2026-10-06", "14:00", 60, { kind: "fixed" });
    const done = newTaskFor("done", "Gym", "2026-10-06", "14:00", 60, { status: "done" });
    expect(dueNotifications(state([doctor, done]), london("2026-10-06T15:00"))).toEqual([]);
    expect(dueNotifications(state([doctor]), london("2026-10-06T13:55")).map((n) => n.title)).toEqual(["Doctor in 5 min"]);
  });

  it("uses a task's own reminder times when it has them", () => {
    const t = { ...calls, reminders: [0] };
    expect(dueNotifications(state([t]), london("2026-10-06T13:55"))).toEqual([]);
    expect(dueNotifications(state([t]), london("2026-10-06T14:00")).map((n) => n.title)).toEqual(["Cold calls starts now"]);
  });

  it("catches up on reminders from the last few minutes, with stable keys to avoid repeats", () => {
    const late = dueNotifications(state([calls]), london("2026-10-06T13:47"));
    const onTime = dueNotifications(state([calls]), london("2026-10-06T13:45"));
    expect(late.map((n) => n.key)).toEqual(onTime.map((n) => n.key));
  });

  it("gives a moved task new keys so its reminders go out again", () => {
    const moved = { ...calls, time: "15:00" };
    const a = dueNotifications(state([calls]), london("2026-10-06T13:45"))[0].key;
    const b = dueNotifications(state([moved]), london("2026-10-06T14:45"))[0].key;
    expect(a).not.toBe(b);
  });
});
