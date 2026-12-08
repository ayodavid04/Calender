import { describe, expect, it } from "vitest";
import { callGate, fitsBlock, followupsDue, parseWindow, pickCalls, stageAfter, tpsState, viewOf, writtenGate, type Board, type Lead, type LeadData, type LogEntry } from "./salesCore";

const data = (over: Partial<LeadData> = {}): LeadData => ({
  kind: "lead",
  name: "A",
  group: "Trades",
  sub: "",
  area: "",
  score: 8,
  problem: "",
  phone: "01942 000000",
  email: "",
  website: "",
  call_window: "",
  call_ask_for: "",
  call_opener: "",
  call_question: "",
  call_ok: "YES after TPS/CTPS screen",
  email_ok: "no email",
  dm_ok: "NO",
  subscriber_type: "unknown, treat as individual",
  tps_ctps_result: "",
  ...over,
});
const lead = (id: string, over: Partial<LeadData> = {}, rest: Partial<Lead> = {}): Lead => ({ id, stage: "new", tps: null, tps_at: null, data: data(over), ...rest });
const log = (lead_id: string, outcome: string, created_at: string, next_date: string | null = null): LogEntry => ({
  id: `${lead_id}-${created_at}`,
  lead_id,
  channel: "call",
  outcome,
  note: null,
  next_date,
  created_at,
});

describe("channels", () => {
  it("needs a TPS/CTPS check before a call", () => {
    expect(callGate(lead("a"))).toBe("screen");
    expect(callGate(lead("a", {}, { tps: "clear" }))).toBe("ok");
    expect(callGate(lead("a", {}, { tps: "listed" }))).toBe("no");
    expect(callGate(lead("a", { call_ok: "no number" }))).toBe("no");
  });
  it("reads the screening already in the CSV", () => {
    expect(tpsState(lead("a", { tps_ctps_result: "TPS/CTPS clear per David (01253 795555)" }))).toBe("clear");
    expect(tpsState(lead("a", { tps_ctps_result: "TPS not registered; CTPS not registered (01942 526225)" }))).toBe("clear");
    expect(tpsState(lead("a", { tps_ctps_result: "TPS REGISTERED; CTPS not registered (01942 494944) - DO NOT CALL" }))).toBe("listed");
    expect(tpsState(lead("a", { tps_ctps_result: "Bury 0161 valid but TPS/CTPS result not given - unscreened" }))).toBe("unscreened");
  });
  it("holds email and DMs for a company matched on name only", () => {
    expect(writtenGate(lead("a", { email_ok: "YES (corporate, business domain)", subscriber_type: "corporate (probable)" }), "email")).toBe("held");
    expect(writtenGate(lead("a", { email_ok: "YES (corporate, business domain)", subscriber_type: "corporate (confirmed)" }), "email")).toBe("ok");
    expect(writtenGate(lead("a", { email_ok: "NO (webmail)" }), "email")).toBe("no");
  });
});

describe("call windows", () => {
  it("reads days and times", () => {
    expect(parseWindow("Tue-Thu 10:00-11:30 or 14:00-16:00")).toEqual({ days: [2, 3, 4], ranges: [[600, 690], [840, 960]] });
    expect(parseWindow("WEEK 2, Mon-Thu 13:30-15:00").days).toEqual([1, 2, 3, 4]);
    expect(parseWindow("").ranges).toEqual([]);
  });
  it("matches a block", () => {
    expect(fitsBlock("Tue-Thu 10:00-11:30 or 14:00-16:00", 4, 840, 900)).toBe(true);
    expect(fitsBlock("Tue-Thu 10:00-11:30", 4, 840, 900)).toBe(false);
    expect(fitsBlock("Tue-Thu 14:00-16:00", 1, 840, 900)).toBe(false);
    expect(fitsBlock("", 4, 840, 900)).toBeNull();
  });
});

describe("pickCalls", () => {
  const today = "2026-12-03";
  it("puts call-backs first, then leads whose time fits, by score", () => {
    const leads = [
      lead("fits", { score: 7, call_window: "Mon-Fri 14:00-15:00" }),
      lead("high", { score: 9, call_window: "Mon-Fri 07:00-08:00" }),
      lead("back", { score: 5 }, { stage: "contacted" }),
      lead("nocall", { call_ok: "no number" }),
      lead("lost", {}, { stage: "lost" }),
    ];
    const picks = pickCalls(leads, [log("back", "call back", "2026-12-01T10:00:00Z", "2026-12-03")], today, 4, { from: 840, to: 900 });
    expect(picks.map((p) => p.lead.id)).toEqual(["back", "fits", "high"]);
  });
  it("leaves out a lead already called today", () => {
    const picks = pickCalls([lead("a")], [log("a", "no answer", "2026-12-03T09:00:00Z")], today, 4, null);
    expect(picks).toEqual([]);
  });
});

describe("follow-ups", () => {
  const board: Board = {
    at: "2026-12-03",
    followups: [{ lead_id: "ag", name: "SIZE", what: "Touch 2 email", due: "2026-11-02", since: "2026-10-26" }],
    waiting: [],
    markets: [],
    agents: [],
  };
  it("shows what's due and drops it once logged", () => {
    const leads = [lead("ag", { kind: "agency" }, { stage: "contacted" })];
    expect(followupsDue(board, leads, [], "2026-12-03")).toHaveLength(1);
    expect(followupsDue(board, leads, [log("ag", "sent", "2026-12-03T10:00:00Z")], "2026-12-03")).toHaveLength(0);
  });
  it("adds call-backs set in the app", () => {
    const leads = [lead("x", { name: "X" }, { stage: "contacted" })];
    expect(followupsDue(null, leads, [log("x", "call back", "2026-12-01T10:00:00Z", "2026-12-02")], "2026-12-03")[0].what).toMatch(/Call back/);
  });
  it("moves stages forward, never back", () => {
    expect(stageAfter("new", "talked")).toBe("talking");
    expect(stageAfter("proposal", "no answer")).toBe("proposal");
    expect(stageAfter("won", "not interested")).toBe("won");
  });
});

describe("viewOf: one list of leads, filtered into David's stages", () => {
  it("puts each lead in one stage, raw to finished", () => {
    const cleared = { call_ok: "YES after TPS/CTPS screen", phone: "0161 000 0000", tps_ctps_result: "TPS/CTPS clear per David (TPSCheck 2026-12-08)" };
    expect(viewOf(lead("a", cleared))).toBe("ready");
    expect(viewOf(lead("b", { call_ok: "YES after TPS/CTPS screen", phone: "0161 000 0000", tps_ctps_result: "" }))).toBe("leads");
    expect(viewOf(lead("c", { ...cleared, tps_ctps_result: "TPS/CTPS REGISTERED per David - DO NOT CALL" }))).toBe("leads");
    expect(viewOf(lead("d", cleared, { stage: "contacted" }))).toBe("outreach");
    expect(viewOf(lead("e", {}, { stage: "talking" }))).toBe("talking");
    expect(viewOf(lead("f", {}, { stage: "proposal" }))).toBe("talking");
    expect(viewOf(lead("g", {}, { stage: "won" }))).toBe("clients");
    expect(viewOf(lead("h", cleared, { stage: "lost" }))).toBe("parked");
  });
});
