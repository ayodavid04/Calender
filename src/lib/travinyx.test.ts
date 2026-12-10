import { describe, expect, it } from "vitest";
import type { Board, Lead, LeadData, LogEntry, TxMarket } from "./salesCore";
import { beforeDial, firmState, lateFollowups, townOf, marketFirms, marketRows, mondayOf, nextSteps, numbers, sheetFor, shortDay, warningLines, warningsOf } from "./travinyx";

const data = (over: Partial<LeadData> = {}): LeadData => ({
  kind: "lead",
  name: "A",
  group: "Field service on job software (H2)",
  sub: "Field service and maintenance",
  area: "",
  score: 7,
  problem: "",
  phone: "01494 511550",
  email: "",
  website: "",
  call_window: "",
  call_ask_for: "",
  call_opener: "",
  call_question: "",
  call_ok: "YES after TPS/CTPS screen (clear 2026-12-08, recheck by 2027-01-05)",
  email_ok: "no",
  dm_ok: "NO",
  subscriber_type: "",
  tps_ctps_result: "TPS/CTPS clear per David (TPSCheck 2026-12-08)",
  screened_date: "2026-12-08",
  market: "h2",
  verify: "keep",
  ...over,
});
const lead = (id: string, over: Partial<LeadData> = {}, rest: Partial<Lead> = {}): Lead => ({ id, stage: "new", tps: null, tps_at: null, data: data({ name: id, ...over }), ...rest });
const listed = { call_ok: "NO (TPS/CTPS registered 2026-12-08)", tps_ctps_result: "TPS/CTPS REGISTERED per David (TPSCheck 2026-12-08) - DO NOT CALL" };
const h1 = { market: "h1", group: "Detailing, tint and valeting (H1)", sub: "detailing, valeting" };
const entry = (lead_id: string, outcome: string, created_at: string, over: Partial<LogEntry> = {}): LogEntry => ({ id: `${lead_id}-${created_at}`, lead_id, channel: "call", outcome, note: null, next_date: null, created_at, ...over });

// The call lists as they were on 8 Dec: H1 7 leads (5 clear, 2 on TPS), H2 8 leads (7 clear, 1 on TPS).
const LEADS: Lead[] = [
  lead("VAL-H1-01", { ...h1, ...listed }),
  lead("VAL-H1-02", h1),
  lead("VAL-H1-03", { ...h1, ...listed }),
  lead("VAL-H1-04", { ...h1, verify: "keep (low)" }),
  lead("VAL-H1-05", h1),
  lead("VAL-H1-06", { ...h1, verify: "keep (two numbers)" }),
  lead("VAL-H1-07", { ...h1, verify: "keep (low)" }),
  lead("VAL-H2-01", { software: "Joblogic" }),
  lead("VAL-H2-02", listed),
  lead("VAL-H2-03"),
  lead("VAL-H2-04", { software: "BigChange" }),
  lead("VAL-H2-05"),
  lead("VAL-H2-06", { sub: "Fire and security", software: "BigChange" }),
  lead("VAL-H2-07"),
  lead("VAL-H2-08"),
  // Not in a market: the driving school David talked to on 3 Dec, and a letting agent from the dropped market.
  lead("SAL01-013", { market: undefined, group: "Driving school", name: "AB Driving School" }, { stage: "talking" }),
  lead("LIV01-001", { market: undefined, group: "Letting/estate agent" }, { stage: "lost" }),
];
const MARKETS: TxMarket[] = [
  { id: "h2", name: "H2 Job software", group: "calls", reach: 5 },
  { id: "h1", name: "H1 Detailing and tint", group: "calls", reach: 5 },
  { id: "h3", name: "Small social housing", group: "short", reach: 2 },
];
const TODAY = "2026-12-10";
const talkedAB = entry("SAL01-013", "talked", "2026-12-03T10:15:00.000Z");

describe("where each firm is", () => {
  it("counts 12 ready to call on 8 Dec's checks, and the TPS checks run out on 5 Jan 2027", () => {
    const firms = marketFirms(LEADS, [talkedAB], TODAY);
    expect(firms).toHaveLength(15);
    expect(firms.filter((f) => f.state === "ready")).toHaveLength(12);
    const w = warningsOf(firms);
    expect(w).toEqual({ unchecked: 0, screen: 0, runsOut: "2027-01-05", tps: 3, confirm: 2 });
    expect(warningLines(w, TODAY).map((l) => l.text)).toEqual(["TPS checks run out on 5 Jan 2027", "3 on TPS, don't call", "2 to confirm still trading"]);
  });

  it("still counts a screen on its 28th day, not the day after", () => {
    expect(firmState(lead("x"), false, "2027-01-05")).toBe("ready");
    expect(firmState(lead("x"), false, "2027-01-06")).toBe("screen");
    const firms = marketFirms(LEADS, [], "2027-01-06");
    expect(firms.filter((f) => f.state === "ready")).toHaveLength(0);
    expect(warningLines(warningsOf(firms), "2027-01-06").map((l) => l.text)).toEqual(["12 waiting for a TPS check", "3 on TPS, don't call"]);
  });

  it("uses a TPS check done in the app before the laptop's", () => {
    const old = lead("x", { screened_date: "2026-10-01" });
    expect(firmState(old, false, TODAY)).toBe("screen");
    expect(firmState({ ...old, tps: "clear", tps_at: "2026-12-09" }, false, TODAY)).toBe("ready");
    expect(firmState({ ...old, tps: "listed", tps_at: "2026-12-09" }, false, TODAY)).toBe("tps");
  });

  it("holds a firm whose check isn't done, and one never screened", () => {
    expect(firmState(lead("x", { verify: "verify: second number" }), false, TODAY)).toBe("unchecked");
    expect(firmState(lead("x", { tps_ctps_result: "", screened_date: undefined }), false, TODAY)).toBe("screen");
  });

  it("moves through the four stages as calls are logged", () => {
    expect(firmState(lead("x", {}, { stage: "contacted" }), true, TODAY)).toBe("contacted");
    expect(firmState(lead("x", {}, { stage: "lost" }), true, TODAY)).toBe("contacted");
    expect(firmState(lead("x", {}, { stage: "lost" }), false, TODAY)).toBe("out");
    expect(firmState(lead("x", {}, { stage: "talking" }), true, TODAY)).toBe("talking");
    expect(firmState(lead("x", {}, { stage: "won" }), true, TODAY)).toBe("client");
  });
});

describe("markets", () => {
  it("gives each market at calls its count in each stage", () => {
    const called = { ...LEADS[9], stage: "contacted" as const };
    const leads = LEADS.map((l) => (l.id === called.id ? called : l));
    const rows = marketRows(MARKETS, marketFirms(leads, [entry(called.id, "no answer", "2026-12-10T09:00:00.000Z")], TODAY));
    expect(rows.map((r) => [r.m.id, r.counts])).toEqual([
      ["h2", { ready: 6, contacted: 1, talking: 0, client: 0 }],
      ["h1", { ready: 5, contacted: 0, talking: 0, client: 0 }],
    ]);
  });

  it("shows a market whose call list arrived before markets.json names it", () => {
    const rows = marketRows([], marketFirms([lead("VAL-H4-01", { market: "h4", group: "Garages (H4)" })], [], TODAY));
    expect(rows[0].m).toMatchObject({ id: "h4", name: "H4 Garages", group: "calls" });
  });
});

describe("numbers", () => {
  const board = {
    at: "2026-12-08",
    followups: [
      { lead_id: "SAL01-A01", name: "SIZE Creative", what: "", due: "2026-11-02", since: "2026-10-26", kind: "agency", sent: "2026-10-26", drafted: false },
      { lead_id: "CHE01-A04", name: "Buzz Panda Digital", what: "", due: "2026-11-02", since: "2026-10-26", kind: "agency", sent: "2026-10-26", drafted: false },
      { lead_id: "BPL01-A02", name: "Fylde Coast Marketing", what: "", due: "2026-11-02", since: "2026-10-26", kind: "agency", sent: "2026-10-26", drafted: false },
      { lead_id: "PRE01-A02", name: "Pumpkin Web Design Ltd", what: "", due: "2026-11-17", since: "2026-11-17", kind: "agency", sent: null, drafted: true },
    ],
    waiting: [],
    markets: [],
    agents: [],
    tx: {
      built_at: "2026-12-08T20:51:30.000Z",
      contacts: { weeks: { "2026-09-14": [12, 0], "2026-10-26": [3, 0], "2026-11-30": [0, 1] }, emails: 15, calls: 1, replies: 0, since: "2026-09-15" },
      markets: MARKETS,
      scripts: {},
      content: [],
      websites: [],
    },
  } satisfies Board;

  it("adds calls logged in the app since the laptop's last sync, and only those", () => {
    const log = [talkedAB, entry("VAL-H2-01", "no answer", "2026-12-09T10:00:00.000Z"), entry("VAL-H2-03", "voicemail", "2026-12-10T10:00:00.000Z")];
    const n = numbers(board, LEADS, log, TODAY);
    expect(n.week).toEqual({ start: "2026-12-07", emails: 0, calls: 2 });
    expect([n.emails, n.calls, n.since, n.replies]).toEqual([15, 3, "2026-09-15", 0]);
    expect(n.weeks).toHaveLength(13);
    expect(n.weeks[0].start).toBe("2026-09-14");
    expect(n.weeks[0].emails).toBe(12);
    expect(n.talking.map((t) => [t.lead.data.name, t.on])).toEqual([["AB Driving School", "2026-12-03"]]);
  });

  it("doesn't count a follow-up David skipped as a contact", () => {
    const n = numbers(board, LEADS, [entry("SAL01-A01", "skipped", "2026-12-09T10:00:00.000Z", { channel: "email" })], TODAY);
    expect(n.emails).toBe(15);
  });

  it("puts the calls first, then the agencies with no reply, then the talk with no next step", () => {
    const firms = marketFirms(LEADS, [talkedAB], TODAY);
    const n = numbers(board, LEADS, [talkedAB], TODAY);
    const late = lateFollowups(board, LEADS, [talkedAB], TODAY);
    expect(late.map((f) => f.name)).toEqual(["SIZE Creative", "Buzz Panda Digital", "Fylde Coast Marketing", "Pumpkin Web Design Ltd"]);
    const steps = nextSteps({ rows: marketRows(MARKETS, firms), late, talking: n.talking, log: [talkedAB], today: TODAY });
    expect(steps.map((s) => [s.title, s.sub])).toEqual([
      ["Call the 12 firms that are ready", "TPS clear until 5 Jan 2027: 7 in H2 Job software, 5 in H1 Detailing and tint"],
      ["Follow up the 3 partner agencies", "SIZE Creative, Buzz Panda Digital and Fylde Coast Marketing. Emailed 26 Oct, no reply"],
      ["AB Driving School: set the next step", "You talked on 3 Dec. No next step is logged."],
    ]);
  });

  it("drops the talk once a next step is booked", () => {
    const booked = entry("SAL01-013", "call back", "2026-12-04T10:00:00.000Z", { next_date: "2026-12-15" });
    const steps = nextSteps({ rows: [], late: [], talking: numbers(board, LEADS, [talkedAB, booked], TODAY).talking, log: [talkedAB, booked], today: TODAY });
    expect(steps).toEqual([]);
  });
});

describe("helpers", () => {
  it("formats days and weeks", () => {
    expect(shortDay("2026-12-08", TODAY)).toBe("8 Dec");
    expect(shortDay("2027-01-05", TODAY)).toBe("5 Jan 2027");
    expect(mondayOf("2026-12-10")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
  });

  it("takes the town from an area", () => {
    expect(townOf("Salford (covers Eccles, Swinton, Sale)")).toBe("Salford");
    expect(townOf("Lytham, Lytham St Annes")).toBe("Lytham");
    expect(townOf("")).toBe("");
  });

  it("drops the laptop's column names from the before-you-dial line", () => {
    const h2 = "call_ok says yes. Show your number. If they say don't call again, add them to `ops/suppression.csv`. Voicemail only where voicemail_ok says yes.";
    expect(beforeDial(h2)).toBe("Show your number. If they say don't call again, add them to ops/suppression.csv. Voicemail only where the call list says yes.");
    expect(beforeDial("call_ok says yes.")).toBeNull();
    expect(beforeDial(undefined)).toBeNull();
  });

  it("fills the firm's software into the call sheet and leaves out lines that aren't for it", () => {
    const script = {
      opener: "I saw you on [Joblogic's / BigChange's] customer page.",
      then: ['Fire and security, swap the question: "Where do your expiry dates live?"', 'Then: "Got ten minutes?"'],
      questions: [["Are you still on [software]?", "Software"]] as [string, string][],
    };
    const s = sheetFor(LEADS[9], { ...script });
    expect(s?.opener).toBe("I saw you on [Joblogic's / BigChange's] customer page.");
    const aes = sheetFor(LEADS[7], script)!;
    expect(aes.opener).toBe("I saw you on Joblogic's customer page.");
    expect(aes.then).toEqual(['Then: "Got ten minutes?"']);
    expect(aes.questions[0][0]).toBe("Are you still on Joblogic?");
    expect(sheetFor(LEADS[12], script)!.then).toHaveLength(2);
  });
});
