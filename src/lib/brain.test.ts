import { describe, expect, it } from "vitest";
import { buildBrain, clip, type BrainInput } from "./brain";
import type { Note } from "./notesCore";
import type { Board, Lead, LeadData } from "./salesCore";
import type { List, Project, Routine, Task } from "./types";

const space = (id: string, name: string, order: number, sections: List["sections"] = []): List => ({ id, name, color: "#3a8fb7", folderId: null, order, sections });
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id,
  title: id,
  notes: "",
  listId: null,
  tags: [],
  priority: 0,
  day: null,
  time: null,
  duration: 30,
  deadline: null,
  kind: "flexible" as Task["kind"],
  status: "todo",
  createdAt: "2026-12-01T09:00:00Z",
  closedAt: null,
  ...over,
});
const routine = (id: string, title: string, listId: string): Routine => ({ id, title, listId, active: true } as unknown as Routine);
const note = (id: string, over: Partial<Note> = {}): Note => ({
  id,
  space_id: null,
  section_id: null,
  project_id: null,
  part_id: null,
  task_id: null,
  author: "me",
  kind: "note",
  title: null,
  body: `${id} body`,
  tidy: null,
  feeling: null,
  day: null,
  images: [],
  created_at: "2026-12-08T10:00:00Z",
  updated_at: "2026-12-08T10:00:00Z",
  deleted_at: null,
  ...over,
});
const lead = (id: string, over: Partial<LeadData> = {}, stage: Lead["stage"] = "new"): Lead => ({
  id,
  stage,
  tps: null,
  tps_at: null,
  data: {
    kind: "lead",
    name: id,
    group: "Field service on job software (H2)",
    sub: "",
    area: "Sheffield, South Yorkshire",
    score: 7,
    problem: "",
    phone: "0114 288 9464",
    email: "",
    website: "",
    call_window: "",
    call_ask_for: "",
    call_opener: "",
    call_question: "",
    call_ok: "YES after TPS/CTPS screen",
    email_ok: "no",
    dm_ok: "NO",
    subscriber_type: "",
    tps_ctps_result: "TPS/CTPS clear",
    screened_date: "2026-12-08",
    market: "h2",
    verify: "keep",
    ...over,
  },
});

const TX = "list-tx";
const TR = "list-tr";
const CR = "list-cr";
const lists = [
  space(TX, "Travinyx", 0, [
    { id: "s-content", name: "Content" },
    { id: "s-web", name: "Websites" },
  ]),
  space(TR, "Trading", 1, [
    { id: "s-gold", name: "Gold" },
    { id: "s-calls", name: "Claude's calls", parentId: "s-gold" },
  ]),
  space(CR, "Career", 2),
];
const project: Project = {
  id: "p1",
  clientId: null,
  name: "Merseyside crime and deprivation",
  notes: "A data platform.",
  status: "active",
  start: "2026-11-20",
  listId: CR,
  features: [{ id: "f1", title: "Ingest" }],
} as unknown as Project;
const board: Board = {
  at: "2026-12-10",
  followups: [],
  waiting: [],
  markets: [],
  agents: [],
  tx: { built_at: "2026-12-10T06:00:00Z", contacts: { weeks: [], emails: 0, calls: 0, replies: 0, since: "" }, markets: [{ id: "h2", name: "H2 Job software", group: "calls", reach: 5 }, { id: "la", name: "Letting agents", group: "dropped", reach: 7 }], scripts: {}, content: [], websites: [] },
  brain: {
    built_at: "2026-12-10T06:06:00Z",
    memories: [
      { id: "project_mm_spark", title: "MM Spark mockup", body: "Wigan electrician.", type: "project", when: "2026-10-14", home: "space:Travinyx/Websites", links: ["m:feedback_trade_sites_conventional", "sk:travinyx-site"] },
      { id: "feedback_trade_sites_conventional", title: "Trade sites: conventional", body: "Home, Services, Work.", type: "feedback", when: null, home: "space:Travinyx/Websites", links: [] },
      { id: "project_gold_desk_watcher", title: "Gold desk watcher", body: "desk_watch.py.", type: "project", when: null, home: "space:Trading/Gold/Claude's calls", links: [] },
      { id: "feedback_he_writes_the_code", title: "He writes the code", body: "Hints only.", type: "feedback", when: null, home: "project:Merseyside", links: [] },
      { id: "project_lead_research", title: "Lead research", body: "Directories.", type: "project", when: null, home: "markets", links: [] },
      { id: "reference_bash_tool_quirks", title: "Bash tool quirks", body: "Write files.", type: "reference", when: null, home: "claude", links: [] },
      { id: "project_gone", title: "Somewhere gone", body: "", type: "project", when: null, home: "space:Nowhere", links: [] },
    ],
    skills: [{ id: "travinyx-site", body: "Every website.", home: "space:Travinyx/Websites" }],
  },
} as unknown as Board;

const input = (over: Partial<BrainInput> = {}): BrainInput => ({
  state: {
    lists,
    projects: [project],
    clients: [{ id: "c1", name: "Nestor", business: "Kash Motors", notes: "Client since Oct.", stage: "client" } as never],
    routines: [routine("r1", "Trading: gold notes, then 45 min", TR), routine("r2", "Trading: gold notes, then 45 min", TR), routine("r3", "Nestor / Kash", TX), routine("r4", "Therapy", CR)],
    tasks: [
      task("t-ingest", { title: "Load the crime data", projectId: "p1", featureId: "f1", listId: CR, tags: ["sql"] }),
      task("t-done", { title: "Pick the data", projectId: "p1", listId: CR, status: "done" }),
      task("c1", { title: "Trading: gold notes, then 45 min", routineId: "r1", listId: TR, day: "2026-12-10" }),
      task("c2", { title: "Trading: gold notes, then 45 min", routineId: "r2", listId: TR, day: "2026-12-11" }),
      task("c3", { title: "Trading: gold notes, then 45 min", routineId: "r2", listId: TR, status: "done" }),
      task("g1", { title: "Gym A: push", listId: CR, day: "2026-12-12" }),
      task("g2", { title: "Gym A: push", listId: CR, day: "2026-12-14" }),
      task("g3", { title: "Gym A: push", listId: CR, day: "2026-12-16" }),
      task("social", { title: "Social media content: Travinyx + Nestor", listId: TX, day: "2026-12-11" }),
      task("doc", { title: "Doctor at 10", listId: CR, day: "2026-12-11" }),
      task("old", { title: "Old thing", listId: CR, status: "done" }),
    ],
  },
  notes: [
    note("on-task", { space_id: CR, project_id: "p1", part_id: "f1", task_id: "t-ingest" }),
    note("on-block", { space_id: TR, task_id: "c1", kind: "session" }),
    note("names-gold", { space_id: TR, body: "Gold, Tue 8 Dec: bias up.", author: "claude", kind: "agent" }),
    note("plain", { space_id: TR, kind: "decision", title: "Keep the demo running" }),
    note("deleted", { space_id: TR, deleted_at: "2026-12-09T00:00:00Z" }),
    note("empty", { space_id: TR, body: "  " }),
  ],
  leads: [lead("AES"), lead("TPS", { call_ok: "NO (TPS/CTPS registered)", tps_ctps_result: "TPS/CTPS REGISTERED - DO NOT CALL" }), lead("LET", { market: "la", group: "Letting agents" }, "lost"), lead("LET2", { market: "la", group: "Letting agents" }, "contacted")],
  log: [],
  board,
  today: "2026-12-10",
  ...over,
});

const at = (g: ReturnType<typeof buildBrain>, id: string) => g.nodes.find((n) => n.id === id);
const upOf = (g: ReturnType<typeof buildBrain>, id: string) => at(g, id)?.up;

describe("buildBrain", () => {
  it("puts you in the middle, then each space and its sections", () => {
    const g = buildBrain(input());
    expect(at(g, "me")?.kind).toBe("core");
    expect(g.areas.map((a) => a.name)).toEqual(["You", "Travinyx", "Trading", "Career", "Claude"]);
    expect(upOf(g, TX)).toBe("me");
    expect(upOf(g, "sec:s-calls")).toBe("sec:s-gold");
    expect(upOf(g, "sec:s-gold")).toBe(TR);
    // Every dot but the centre and the tags sits inside something.
    expect(g.nodes.filter((n) => !n.up && n.kind !== "core" && n.kind !== "tag")).toEqual([]);
  });

  it("files projects, parts and tasks, with done tasks marked", () => {
    const g = buildBrain(input());
    expect(upOf(g, "p:p1")).toBe(CR);
    expect(upOf(g, "f:f1")).toBe("p:p1");
    expect(upOf(g, "t:t-ingest")).toBe("f:f1");
    expect(at(g, "t:t-done")?.done).toBe(true);
    expect(at(g, "p:p1")?.meta).toBe("1 of 2 tasks done");
    // The tag joins what carries it.
    expect(g.links).toContainEqual(["tag:sql", "f:f1", "tag"]);
  });

  it("makes one dot per repeating block and per repeated loose task, in the section or client its title names", () => {
    const g = buildBrain(input());
    const gold = g.nodes.filter((n) => n.kind === "routine" && n.label.startsWith("Trading: gold"));
    expect(gold).toHaveLength(1);
    expect(gold[0].meta).toBe("Booked 3 times, 2 still ahead");
    expect(gold[0].up).toBe("sec:s-gold");
    expect(at(g, `r:${TX}:nestor-kash`)?.up).toBe("c:c1");
    expect(at(g, `l:${TX}:social-media-content-travinyx-nestor`)?.up).toBe("sec:s-content");
    const gym = at(g, `l:${CR}:gym-a-push`);
    expect(gym?.kind).toBe("routine");
    expect(gym?.meta).toBe("Booked 3 times, 3 still ahead");
    // Done loose tasks and health appointments stay out.
    expect(g.nodes.some((n) => /Old thing|Doctor|Therapy/.test(n.label))).toBe(false);
  });

  it("hangs notes on their task, their block, the section they name, else their space", () => {
    const g = buildBrain(input());
    expect(upOf(g, "n:on-task")).toBe("t:t-ingest");
    expect(upOf(g, "n:on-block")).toMatch(/^r:/);
    expect(upOf(g, "n:names-gold")).toBe("sec:s-gold");
    expect(upOf(g, "n:plain")).toBe(TR);
    expect(at(g, "n:plain")?.label).toBe("Keep the demo running");
    expect(at(g, "n:plain")?.sort).toBe("Decision");
    expect(at(g, "n:names-gold")?.by).toBe("Claude");
    expect(at(g, "n:deleted")).toBeUndefined();
    expect(at(g, "n:empty")).toBeUndefined();
  });

  it("shows the markets, the firms at calls and any firm you've spoken to", () => {
    const g = buildBrain(input());
    expect(upOf(g, "markets")).toBe(TX);
    expect(upOf(g, "mk:h2")).toBe("markets");
    expect(at(g, "fm:AES")?.body).toBe("Ready to call. The TPS check is good until 5 Jan 2027.");
    expect(at(g, "fm:AES")?.meta).toBe("Sheffield");
    expect(at(g, "fm:TPS")?.body).toBe("On the TPS register. Don't call.");
    expect(at(g, "fm:AES")?.open).toEqual({ place: "tx:markets/h2/AES" });
    // A dropped market keeps the firms you spoke to, not the rest.
    expect(at(g, "fm:LET2")?.up).toBe("mk:la");
    expect(at(g, "fm:LET")).toBeUndefined();
  });

  it("places Claude's memories where they belong, linked to each other and to skills", () => {
    const g = buildBrain(input());
    expect(upOf(g, "m:project_mm_spark")).toBe("sec:s-web");
    expect(at(g, "m:project_mm_spark")?.area).toBe(TX);
    expect(at(g, "m:project_mm_spark")?.sort).toBe("Project memory");
    expect(upOf(g, "m:project_gold_desk_watcher")).toBe("sec:s-calls");
    expect(upOf(g, "m:feedback_he_writes_the_code")).toBe("p:p1");
    expect(upOf(g, "m:project_lead_research")).toBe("markets");
    expect(upOf(g, "m:reference_bash_tool_quirks")).toBe("claude");
    // A home that no longer exists falls back to Claude.
    expect(upOf(g, "m:project_gone")).toBe("claude");
    expect(upOf(g, "sk:travinyx-site")).toBe("sec:s-web");
    expect(g.links).toContainEqual(["m:project_mm_spark", "m:feedback_trade_sites_conventional", "link"]);
    expect(g.links).toContainEqual(["m:project_mm_spark", "sk:travinyx-site", "link"]);
    expect(g.memoryAt).toBe("2026-12-10T06:06:00Z");
  });

  it("works before the laptop has sent any memory or markets", () => {
    const g = buildBrain(input({ board: null, leads: [] }));
    expect(at(g, "claude")).toBeUndefined();
    expect(at(g, "markets")).toBeUndefined();
    expect(g.areas.map((a) => a.id)).not.toContain("claude");
    expect(g.memoryAt).toBeNull();
  });

  it("gives a space's Brain only that space, with the space in the middle", () => {
    const g = buildBrain(input(), TR);
    expect(g.nodes.every((n) => n.area === TR)).toBe(true);
    expect(at(g, TR)?.up).toBeUndefined();
    expect(at(g, "me")).toBeUndefined();
    expect(at(g, "m:project_gold_desk_watcher")).toBeDefined();
    expect(g.links.every(([a, b]) => at(g, a) && at(g, b))).toBe(true);
    expect(g.areas.map((a) => a.id)).toEqual([TR]);
  });

  it("cuts long text at a word", () => {
    expect(clip("one two three four", 10)).toBe("one two…");
    expect(clip("short", 10)).toBe("short");
  });
});
