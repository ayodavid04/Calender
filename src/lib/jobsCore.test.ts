import { describe, expect, it } from "vitest";
import { interviewsDone, leftOut, listDayFor, manualId, sentByDay, toApply, toRegister, unanswered, working, type Agency, type Job } from "./jobsCore";

const TODAY = "2026-12-19";
let n = 0;
const job = (over: Partial<Job> = {}): Job => ({
  id: `j${++n}`,
  found: "2026-12-14",
  title: "Data Analyst",
  co: "Acme",
  place: "Remote",
  pay: "£40,000",
  zone: "above",
  match: "Strong",
  route: "direct",
  status: "To apply",
  on: null,
  iv: null,
  ...over,
});
const titles = (l: Job[]) => l.map((j) => j.title);

describe("to apply", () => {
  it("puts strong data and BI jobs first, the one closing soonest on top", () => {
    const g = toApply(
      [
        job({ title: "BI Analyst", zone: "ask" }),
        job({ title: "Data Analyst A", left: 2000 }),
        job({ title: "Data Analyst B", left: 2100 }),
        job({ title: "People MI Analyst", zone: "top" }),
        job({ title: "Reporting Analyst", closes: "2027-01-10" }),
      ],
      TODAY,
    );
    expect(titles(g.first)).toEqual(["Reporting Analyst", "Data Analyst B", "Data Analyst A", "People MI Analyst", "BI Analyst"]);
  });

  it("puts the plain title ahead of a narrower one when nothing else splits them", () => {
    const g = toApply([job({ title: "Metering Data Analyst", zone: "ask" }), job({ title: "Business Intelligence Analyst", zone: "ask" })], TODAY);
    expect(titles(g.first)).toEqual(["Business Intelligence Analyst", "Metering Data Analyst"]);
  });

  it("keeps the first group to five, and only strong ones with pay that could reach the target", () => {
    const g = toApply(
      [
        ...Array.from({ length: 6 }, () => job()),
        job({ title: "Data Analyst stretch", match: "Stretch" }),
        job({ title: "Data Analyst low", zone: "gap" }),
        job({ title: "Data Analyst held", hold: "needs clearance" }),
        job({ title: "Data Controller" }),
      ],
      TODAY,
    );
    expect(g.first).toHaveLength(5);
    expect(titles(g.rest)).toEqual(expect.arrayContaining(["Data Analyst stretch", "Data Analyst low", "Data Analyst held", "Data Controller"]));
  });

  it("puts every open job in exactly one group", () => {
    const jobs = [
      job(),
      job({ match: "Poor", why: "Needs SAP" }),
      job({ found: "2026-11-01" }),
      job({ closes: "2026-12-02" }),
      job({ title: "Full Stack Developer" }),
      job({ title: "Finance Administrator", match: null }),
      job({ status: "Applied" }),
      job({ status: "Skipped" }),
    ];
    const g = toApply(jobs, TODAY);
    const all = [...g.first, ...g.rest, ...g.out, ...g.old];
    expect(all).toHaveLength(6);
    expect(new Set(all.map((j) => j.id)).size).toBe(6);
    expect(g.old).toHaveLength(2);
    expect(g.out).toHaveLength(2);
  });

  it("keeps an old advert that hasn't reached its closing date", () => {
    const g = toApply([job({ found: "2026-11-01", closes: "2027-01-10" })], TODAY);
    expect(g.first).toHaveLength(1);
    expect(toApply([job({ closes: TODAY })], TODAY).first).toHaveLength(1);
  });

  it("leaves out developer, sales and senior jobs, not data ones", () => {
    expect(leftOut(job({ title: "AI Developer" }))).toMatch(/developer/);
    expect(leftOut(job({ title: "Customer Service Adviser" }))).toBeTruthy();
    expect(leftOut(job({ title: "Senior Data Analyst" }))).toBeTruthy();
    expect(leftOut(job({ title: "BI Developer" }))).toBeNull();
    expect(leftOut(job({ title: "Data Engineer" }))).toBeNull();
    expect(leftOut(job({ out: "too far" }))).toBe("too far");
  });
});

describe("slots", () => {
  it("matches each slot with the list made for it", () => {
    expect(listDayFor("2026-12-20")).toBe("2026-12-20"); // Sunday: that afternoon's
    expect(listDayFor("2026-12-21")).toBe("2026-12-18"); // Monday: Friday evening's
    expect(listDayFor("2026-12-22")).toBe("2026-12-21"); // Tuesday: Monday evening's
  });
});

describe("applied", () => {
  it("groups what was sent by day, newest first, no date last", () => {
    const g = sentByDay([job({ status: "Applied", on: "2026-11-15" }), job({ status: "Rejected", on: "2026-12-01" }), job({ status: "No reply" }), job(), job({ status: "Skipped" })]);
    expect(g.map(([d, l]) => [d, l.length])).toEqual([["2026-12-01", 1], ["2026-11-15", 1], ["", 1]]);
  });

  it("asks about silence after four weeks, and about interviews once they've happened", () => {
    const jobs = [
      job({ status: "Applied", on: "2026-11-21" }),
      job({ status: "Applied", on: "2026-11-22" }),
      job({ status: "Interview", iv: "2026-12-18" }),
      job({ status: "Interview", iv: "2026-12-19" }),
      job({ status: "Interview", iv: "yes" }),
      job({ status: "Rejected", iv: "2026-12-01" }),
    ];
    expect(unanswered(jobs, TODAY)).toHaveLength(1);
    expect(interviewsDone(jobs, TODAY)).toHaveLength(1);
  });
});

describe("what's working", () => {
  it("counts an interview even after the job was turned down", () => {
    const w = working([
      job({ status: "Rejected", iv: "2026-12-01", route: "agency", cv: "Data Analyst" }),
      ...Array.from({ length: 10 }, () => job({ status: "Applied", on: "2026-11-15" })),
      job({ status: "Applied", on: "2026-11-16" }),
      job(),
    ]);
    expect(w.lead).toBe("The only interview recorded came through an agency.");
    expect([w.sent, w.known]).toEqual([12, 1]);
    expect(w.route).toEqual([
      { name: "Through an agency", sent: 1, interviews: 1, rejected: 1, silent: 0 },
      { name: "Straight to the employer", sent: 11, interviews: 0, rejected: 0, silent: 11 },
    ]);
    expect(w.batch.map((t) => [t.name, t.sent])).toEqual([["10 or more in a day", 10], ["Fewer than 10 in a day", 1], ["No date recorded", 1]]);
    expect(w.cv.map((t) => t.name)).toEqual(["Data Analyst", "Not recorded"]);
  });

  it("says nothing it can't back up when there are no interviews", () => {
    expect(working([job({ status: "Applied" })]).lead).toBe("No interviews from 1 sent.");
    expect(working([]).lead).toBe("Nothing sent yet.");
  });
});

describe("agencies", () => {
  it("offers this week's picks first, then data agencies, never one already answered", () => {
    const a = (name: string, over: Partial<Agency> = {}): Agency => ({ id: name, name, say: "", order: ++n, status: "", on: null, ...over });
    const l = toRegister([a("Admin"), a("Two", { next: 2 }), a("Data", { cv: "Data Analyst" }), a("One", { next: 1 }), a("Gone", { next: 1, status: "swap" })]);
    expect(l.map((x) => x.name)).toEqual(["One", "Two", "Data"]);
  });
});

it("makes the same id as the laptop for a job with no link", () => {
  expect(manualId(" Acme Ltd ", "Data Analyst ")).toBe("manual:acme ltd:data analyst");
});
