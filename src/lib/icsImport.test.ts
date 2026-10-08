import { describe, expect, it } from "vitest";
import { parseIcs, routinesFromIcs } from "./icsImport";

const ics = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/London:20261005T090500",
  "DTEND;TZID=Europe/London:20261005T092000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  "SUMMARY:Trading: mark levels",
  "DESCRIPTION:PDH/PDL\\, PWH/PWL\\, daily open\\, weekly open\\, overnight/Asia ",
  " H/L\\, London H/L so far.",
  "TRANSP:OPAQUE",
  "BEGIN:VALARM",
  "TRIGGER:-PT5M",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/London:20261005T094500",
  "DTEND;TZID=Europe/London:20261005T100000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  "SUMMARY:Travinyx check: enquiries\\, follow-ups\\, top 3",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/London:20261005T125000",
  "DTEND;TZID=Europe/London:20261005T133000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  "SUMMARY:Lunch",
  "TRANSP:TRANSPARENT",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/London:20261006T194500",
  "DTEND;TZID=Europe/London:20261006T204500",
  "RRULE:FREQ=WEEKLY;BYDAY=TU,TH",
  "SUMMARY:Travinyx building",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/London:20261004T233000",
  "DTEND;TZID=Europe/London:20261005T080000",
  "RRULE:FREQ=WEEKLY;BYDAY=SU",
  "SUMMARY:Sleep (Sun night)",
  "BEGIN:VALARM",
  "TRIGGER:-PT15M",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/London:20261008T183000",
  "DTEND;TZID=Europe/London:20261008T190000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  "SUMMARY:Job applications",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("calendar file import", () => {
  const { routines } = routinesFromIcs(parseIcs(ics));
  const byTitle = (t: string) => routines.filter((r) => r.title === t);

  it("reads every repeating block", () => {
    expect(parseIcs(ics)).toHaveLength(6);
  });

  it("locks morning trading prep at its exact slot, with its levels as a checklist and its alarm", () => {
    const [levels] = byTitle("Trading: mark levels");
    expect(levels).toMatchObject({
      locked: true,
      listName: "Trading",
      ideal: "09:05",
      duration: 15,
      window: { start: "09:05", end: "09:20" },
      freq: { type: "days", days: [1, 2, 3, 4, 5] },
      reminders: [5],
    });
    expect(levels.checklist).toEqual(["PDH/PDL", "PWH/PWL", "daily open", "weekly open", "overnight/Asia H/L", "London H/L so far"]);
  });

  it("turns 'name: a, b, c' titles into a checklist", () => {
    expect(byTitle("Travinyx check: enquiries, follow-ups, top 3")[0]).toMatchObject({
      listName: "Travinyx",
      locked: false,
      checklist: ["enquiries", "follow-ups", "top 3"],
    });
  });

  it("ranks the day: trading prep and job hunting high, build blocks medium, meals none", () => {
    const pr = (t: string) => byTitle(t)[0].priority;
    expect(pr("Trading: mark levels")).toBe(3);
    expect(pr("Job applications")).toBe(3);
    expect(pr("Sleep (Sun night)")).toBe(3);
    expect(pr("Travinyx building")).toBe(2);
    expect(pr("Travinyx check: enquiries, follow-ups, top 3")).toBe(2);
    expect(pr("Lunch")).toBe(0);
  });

  it("lets lunch give way and stay near its time, with no reminders", () => {
    expect(byTitle("Lunch")[0]).toMatchObject({ priority: 0, window: { start: "12:20", end: "15:00" }, reminders: [] });
  });

  it("marks build blocks as time for that list's to-dos, movable through the day", () => {
    expect(byTitle("Travinyx building")[0]).toMatchObject({ holdsTasks: true, window: { start: "06:00", end: "23:30" } });
    expect(byTitle("Job applications")[0]).toMatchObject({ holdsTasks: true, listName: "Career" });
  });

  it("splits sleep that crosses midnight into the night before and the morning after", () => {
    const sleep = byTitle("Sleep (Sun night)");
    expect(sleep.map((s) => [s.freq, s.ideal, s.duration])).toEqual([
      [{ type: "days", days: [0] }, "23:30", 30],
      [{ type: "days", days: [1] }, "00:00", 480],
    ]);
    expect(sleep.every((s) => s.locked)).toBe(true);
  });
});
