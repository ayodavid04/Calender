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
    expect(dueNotifications(state([doctor]), london("2026-10-06T13:55")).map((n) => n.title)).toEqual(["Doctor in 5 min. Time to get ready."]);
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

  describe("appointments, routines and constant reminders", () => {
    const doctor = newTaskFor("doc", "Doctor", "2026-10-06", "14:00", 30, { kind: "fixed" });
    const titles = (tasks: Task[], time: string, day = "2026-10-06") =>
      dueNotifications(state(tasks), london(`${day}T${time}`)).map((n) => n.title);

    it("gives appointments their own reminders: a day, an hour and 20 minutes before", () => {
      expect(titles([doctor], "14:00", "2026-10-05")).toEqual(["Doctor tomorrow at 2pm"]);
      expect(titles([doctor], "13:00")).toEqual(["Doctor in 1 hour"]);
      expect(titles([doctor], "13:40")).toEqual(["Doctor in 20 min. Time to get ready."]);
    });

    it("keeps reminding an appointment every 5 minutes from the start until tapped", () => {
      expect(titles([doctor], "14:00")).toEqual(["Doctor now"]);
      expect(titles([doctor], "14:10")).toEqual(["Still on: Doctor"]);
      expect(titles([{ ...doctor, ackAt: "2026-10-06T13:01:00Z" }], "14:10")).toEqual([]);
      expect(titles([doctor], "14:30")).toEqual([]); // 6 times max
    });

    it("nags high priority tasks, and lets any item switch it on or off", () => {
      const urgent = newTaskFor("u", "Send proposal", "2026-10-06", "10:00", 60, { priority: 3 });
      expect(titles([urgent], "10:05")).toEqual(["Still on: Send proposal"]);
      expect(titles([{ ...urgent, nag: false }], "10:05")).toEqual([]);
      expect(titles([{ ...doctor, nag: false }], "14:05")).toEqual([]);
    });

    it("doesn't nag high priority routine slots unless asked to", () => {
      const calls = newTaskFor("c", "Cold calls", "2026-10-06", "10:00", 60, { priority: 3, routineId: "calls", occurrence: "2026-10-06" });
      expect(titles([calls], "10:05")).toEqual([]);
      expect(titles([{ ...calls, nag: true }], "10:05")).toEqual(["Still on: Cold calls"]);
    });

    it("gives routine slots one ping 5 minutes before and asks once afterwards", () => {
      const gym = newTaskFor("g", "Gym", "2026-10-06", "18:00", 60, { routineId: "gym", occurrence: "2026-10-06" });
      expect(titles([gym], "17:00")).toEqual([]);
      expect(titles([gym], "17:55")).toEqual(["Gym in 5 min"]);
      expect(titles([gym], "19:00")).toEqual(["Did you do Gym?"]);
      expect(titles([gym], "19:15")).toEqual([]);
    });

    it("sends countdown alerts at 9am a week before, the day before and on the day", () => {
      const trip = newTaskFor("trip", "Trip to Dublin", "2026-10-20", null, 30, { countdown: true });
      expect(titles([trip], "09:00", "2026-10-13")).toEqual(["7 days to Trip to Dublin"]);
      expect(titles([trip], "09:00", "2026-10-19")).toEqual(["Tomorrow: Trip to Dublin"]);
      expect(titles([trip], "09:00", "2026-10-20")).toEqual(["Today: Trip to Dublin"]);
      expect(titles([trip], "09:00", "2026-10-15")).toEqual([]);
    });
  });
});
