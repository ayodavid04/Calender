/**
 * The Brain: a view over the planner (spaces, projects, tasks and notes), Travinyx's markets and Claude's memory.
 * It isn't a second store. The graph is built from what the app already has loaded, each time the Brain opens.
 */
import type { AppState, Task } from "./types";
import type { Note } from "./notesCore";
import type { Board, Lead, LogEntry } from "./salesCore";
import { marketFirms, shortDay, townOf, dayOf, type Firm } from "./travinyx";

export type BrainKind = "core" | "area" | "group" | "client" | "project" | "market" | "part" | "routine" | "skill" | "memory" | "tag" | "note" | "firm" | "task";
/** "in": the second sits inside the first. "link": a memory names another. "tag": a tag joins it. */
export type BrainRel = "in" | "link" | "tag";

/** Where tapping a dot's button goes: a place in the app, a task to edit or a repeating block to edit. */
export type BrainOpen = { place: string } | { task: string } | { routine: string };

export interface BrainNode {
  id: string;
  label: string;
  kind: BrainKind;
  /** The space it belongs to: a list id, "claude", or "me" for the centre. A space's own dot has its id as its area. */
  area: string;
  /** The dot it sits inside, for the trail. */
  up?: string;
  body?: string;
  meta?: string;
  when?: string | null;
  done?: boolean;
  /** Who wrote a note. */
  by?: string;
  /** What sort of note or memory it is, in words. */
  sort?: string;
  feeling?: string | null;
  open?: BrainOpen;
}
export type BrainLink = [string, string, BrainRel];
export interface BrainArea {
  id: string;
  name: string;
  color: string;
}
export interface BrainGraph {
  nodes: BrainNode[];
  links: BrainLink[];
  /** "me" first (the centre, not in the legend), then the spaces in sidebar order, then Claude. */
  areas: BrainArea[];
  /** When Claude's memory was last sent from the laptop. */
  memoryAt: string | null;
}

export interface BrainInput {
  state: Pick<AppState, "lists" | "tasks"> & Partial<Pick<AppState, "routines" | "clients" | "projects">>;
  notes: Note[];
  leads: Lead[];
  log: LogEntry[];
  board: Board | null;
  today: string;
}

export const ME_COLOR = "#3b4757";
export const CLAUDE_COLOR = "#a3479b";

/** Tasks the Brain leaves out, as the mockup did: health and benefits stay off a screen that's easy to show someone. */
const HIDE = /therap|doctor|\bGP\b|benefit|universal credit/i;

const NOTE_SORT: Record<string, string> = { note: "Note", session: "Session note", decision: "Decision", evidence: "Evidence", agent: "Claude's note", day: "Journal entry" };
const MEM_SORT: Record<string, string> = { user: "About you", feedback: "How you want things done", project: "Project memory", reference: "Reference" };
const MARKET_SAY: Record<string, string> = { calls: "At calls", short: "Stopped at the shortlist", park: "Screened, then parked", dropped: "Dropped after calls", wait: "Not looked at yet" };

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** Cut at a word, never mid-word. */
export function clip(s: string | null | undefined, n: number): string {
  const t = (s ?? "").trim();
  if (t.length <= n) return t;
  let c = t.slice(0, n - 1);
  const sp = c.lastIndexOf(" ");
  if (sp > n * 0.55) c = c.slice(0, sp);
  return c.replace(/[\s,.:;(+-]+$/, "") + "…";
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const wordRe = (w: string) => new RegExp(`(^|[^a-z0-9])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i");
/** A note's first line, without list marks or heading hashes. */
const firstLine = (s: string) => (s.split("\n").find((l) => l.trim()) ?? "").replace(/^[-#*>\s]+/, "");
const who = (a: string) => (a === "me" ? "You" : a === "claude" ? "Claude" : a);

function firmSay(f: Firm, today: string): string {
  switch (f.state) {
    case "ready":
      return f.until ? `Ready to call. The TPS check is good until ${shortDay(f.until, today)}.` : "Ready to call.";
    case "tps":
      return "On the TPS register. Don't call.";
    case "screen":
      return "Needs a TPS check before you call.";
    case "unchecked":
      return "Found, not checked yet.";
    case "out":
      return f.lead.data.lost_reason ? `Out: ${f.lead.data.lost_reason}` : "Can't be called.";
    case "contacted":
      return "Contacted.";
    case "talking":
      return "Talking.";
    case "client":
      return "A client.";
  }
}

export function buildBrain(input: BrainInput, only: string | null = null): BrainGraph {
  const { state, today } = input;
  const nodes: BrainNode[] = [];
  const links: BrainLink[] = [];
  const byId = new Map<string, BrainNode>();
  const seen = new Set<string>();
  const add = (n: BrainNode) => {
    const had = byId.get(n.id);
    if (had) return had;
    nodes.push(n);
    byId.set(n.id, n);
    return n;
  };
  const link = (a: string | null | undefined, b: string | null | undefined, rel: BrainRel = "in") => {
    if (!a || !b || a === b || !byId.has(a) || !byId.has(b)) return false;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return false;
    seen.add(key);
    links.push([a, b, rel]);
    const child = byId.get(b)!;
    if (rel === "in" && !child.up) child.up = a;
    return true;
  };
  const areaOf = (id: string) => byId.get(id)?.area ?? "me";

  add({ id: "me", label: "You", kind: "core", area: "me", body: "Everything in your planner, and how it connects." });

  /* ---------- spaces and their sections ---------- */
  const lists = [...state.lists].sort((a, b) => a.order - b.order);
  const areas: BrainArea[] = [{ id: "me", name: "You", color: ME_COLOR }];
  // A task goes in the section its title names ("Trading: gold notes" in Gold), deepest first.
  const sectionWords = new Map<string, { id: string; re: RegExp; depth: number }[]>();
  for (const l of lists) {
    areas.push({ id: l.id, name: l.name, color: l.color });
    add({ id: l.id, label: l.name, kind: "area", area: l.id, open: { place: `list:${l.id}` } });
    link("me", l.id);
    const secs = l.sections ?? [];
    const words: { id: string; re: RegExp; depth: number }[] = [];
    for (const s of [...secs.filter((x) => !x.parentId), ...secs.filter((x) => x.parentId)]) {
      const parent = s.parentId && byId.has(`sec:${s.parentId}`) ? `sec:${s.parentId}` : l.id;
      add({ id: `sec:${s.id}`, label: s.name, kind: "group", area: l.id, open: { place: `list:${l.id}/${s.id}` } });
      link(parent, `sec:${s.id}`);
      words.push({ id: `sec:${s.id}`, re: wordRe(s.name), depth: parent === l.id ? 0 : 1 });
    }
    sectionWords.set(l.id, words.sort((a, b) => b.depth - a.depth));
  }
  const sectionFor = (list: string, title: string) => sectionWords.get(list)?.find((w) => w.re.test(title))?.id ?? null;

  /* ---------- Travinyx: its markets and the firms being called ---------- */
  const tx = lists.find((l) => l.name.trim().toLowerCase() === "travinyx") ?? null;
  const markets = input.board?.tx?.markets ?? [];
  let marketsId: string | null = null;
  if (tx && markets.length) {
    const sec = (tx.sections ?? []).find((s) => /market|lead/i.test(s.name));
    if (sec) marketsId = `sec:${sec.id}`;
    else {
      marketsId = "markets";
      add({ id: marketsId, label: "Markets", kind: "group", area: tx.id, body: "The industries being tested, from research to calls.", open: { place: "tx:markets" } });
      link(tx.id, marketsId);
    }
    for (const m of markets) {
      add({ id: `mk:${m.id}`, label: m.name, kind: "market", area: tx.id, body: flat([m.seg, m.test].filter(Boolean).join(" ")) || m.verdict || "", meta: MARKET_SAY[m.group], open: { place: `tx:markets/${m.id}` } });
      link(marketsId, `mk:${m.id}`);
    }
    // The firms at calls, and any firm you've spoken to wherever its market is now.
    for (const f of marketFirms(input.leads, input.log, today)) {
      const m = markets.find((x) => x.id === f.market);
      const spoken = f.state === "contacted" || f.state === "talking" || f.state === "client";
      if (!m || (m.group !== "calls" && !spoken)) continue;
      const d = f.lead.data;
      add({ id: `fm:${f.lead.id}`, label: d.name, kind: "firm", area: tx.id, body: firmSay(f, today), meta: [townOf(d.area ?? ""), d.software].filter(Boolean).join(" · "), open: { place: `tx:markets/${m.id}/${f.lead.id}` } });
      link(`mk:${m.id}`, `fm:${f.lead.id}`);
    }
  }

  /* ---------- clients, projects, their parts and tasks ---------- */
  const clients = state.clients ?? [];
  const clientWords: { id: string; re: RegExp[] }[] = [];
  for (const c of clients) {
    const home = tx?.id ?? "me";
    const label = c.business || c.name;
    const stage = c.stage === "client" ? "Client" : c.stage === "lead" ? "Lead" : "Past client";
    add({ id: `c:${c.id}`, label, kind: "client", area: areaOf(home), body: clip(c.notes, 360), meta: [c.name && c.name !== label ? c.name : null, stage].filter(Boolean).join(" · "), open: { place: `client:${c.id}` } });
    link(home, `c:${c.id}`);
    // "Nestor / Kash" is about Kash Motors: the person's name or the business's first word.
    const words = [c.name, (c.business ?? "").split(/\s+/)[0]].filter((w): w is string => !!w && w.length >= 3);
    clientWords.push({ id: `c:${c.id}`, re: words.map(wordRe) });
  }
  const clientFor = (title: string) => clientWords.find((c) => c.re.some((r) => r.test(title)))?.id ?? null;

  const tagged = new Map<string, { area: string; at: Set<string> }>();
  const tagIt = (t: Task, at: string) => {
    for (const g of t.tags ?? []) {
      const had = tagged.get(g) ?? { area: areaOf(at), at: new Set<string>() };
      had.at.add(at);
      tagged.set(g, had);
    }
  };

  const tasksOf = new Map<string, Task[]>();
  for (const t of state.tasks) if (t.projectId) tasksOf.set(t.projectId, [...(tasksOf.get(t.projectId) ?? []), t]);
  for (const p of state.projects ?? []) {
    const client = p.clientId && byId.has(`c:${p.clientId}`) ? `c:${p.clientId}` : null;
    const area = p.listId && byId.has(p.listId) ? p.listId : client ? areaOf(client) : "me";
    const ts = (tasksOf.get(p.id) ?? []).filter((t) => !HIDE.test(t.title));
    const done = ts.filter((t) => t.status === "done").length;
    const pid = `p:${p.id}`;
    add({ id: pid, label: p.name, kind: "project", area, body: clip(p.notes, 360), meta: `${done} of ${ts.length} tasks done`, when: p.start, open: { place: `project:${p.id}` } });
    link(client ?? area, pid);
    for (const f of p.features ?? []) {
      const pt = ts.filter((t) => t.featureId === f.id);
      add({ id: `f:${f.id}`, label: f.title, kind: "part", area, meta: `${pt.filter((t) => t.status === "done").length} of ${pt.length} done`, open: { place: `project:${p.id}/${f.id}` } });
      link(pid, `f:${f.id}`);
    }
    for (const t of ts) {
      const home = t.featureId && byId.has(`f:${t.featureId}`) ? `f:${t.featureId}` : pid;
      const isDone = t.status === "done";
      add({ id: `t:${t.id}`, label: flat(t.title), kind: "task", area, done: isDone, body: clip(t.notes, 240), when: t.day, meta: isDone ? "Done" : t.day ? `On ${shortDay(t.day, today)}` : "To do", open: { task: t.id } });
      link(home, `t:${t.id}`);
      tagIt(t, home);
    }
  }

  /* ---------- repeating blocks and loose tasks: one dot per title ---------- */
  const listOf = (id: string | null | undefined) => (id && byId.has(id) ? id : "me");
  const homeFor = (list: string, title: string) => sectionFor(list, title) ?? clientFor(title) ?? list;
  // Which dot each routine's copies and each loose task ended up in, for the notes written on them.
  const routineDot = new Map<string, string>();
  const taskDot = new Map<string, string>();

  const copies = new Map<string, Task[]>();
  for (const t of state.tasks) if (t.routineId) copies.set(t.routineId, [...(copies.get(t.routineId) ?? []), t]);
  const blocks = new Map<string, { list: string; title: string; ids: string[]; all: number; open: number; tasks: Task[] }>();
  for (const r of state.routines ?? []) {
    if (!r.active || HIDE.test(r.title)) continue;
    const list = listOf(r.listId);
    const key = `r:${list}:${slug(flat(r.title))}`;
    const b = blocks.get(key) ?? { list, title: flat(r.title), ids: [], all: 0, open: 0, tasks: [] };
    const cs = copies.get(r.id) ?? [];
    b.ids.push(r.id);
    b.all += cs.length;
    b.open += cs.filter((t) => t.status === "todo").length;
    b.tasks.push(...cs);
    blocks.set(key, b);
  }
  for (const [key, b] of blocks) {
    add({ id: key, label: b.title, kind: "routine", area: b.list, meta: b.all ? `Booked ${b.all} times, ${b.open} still ahead` : "Repeating block", open: { routine: b.ids[0] } });
    const home = homeFor(b.list, b.title);
    link(home, key);
    for (const id of b.ids) routineDot.set(id, key);
    for (const t of b.tasks) tagIt(t, key);
  }

  const loose = new Map<string, { list: string; title: string; tasks: Task[] }>();
  for (const t of state.tasks) {
    if (t.projectId || t.routineId || HIDE.test(t.title)) continue;
    const list = listOf(t.listId);
    const title = flat(t.title);
    const key = `l:${list}:${slug(title)}`;
    const g = loose.get(key) ?? { list, title, tasks: [] };
    g.tasks.push(t);
    loose.set(key, g);
  }
  for (const [key, g] of loose) {
    const open = g.tasks.filter((t) => t.status === "todo");
    if (!open.length) continue;
    const one = g.tasks.length === 1 ? g.tasks[0] : null;
    const next = [...open].sort((a, b) => ((a.day ?? "9") < (b.day ?? "9") ? -1 : 1))[0];
    add({
      id: key,
      label: g.title,
      kind: g.tasks.length > 2 ? "routine" : "task",
      area: g.list,
      body: one ? clip(one.notes, 240) : undefined,
      when: next.day,
      meta: one ? (one.day ? `On ${shortDay(one.day, today)}` : "To do") : `Booked ${g.tasks.length} times, ${open.length} still ahead`,
      open: { task: next.id },
    });
    link(homeFor(g.list, g.title), key);
    for (const t of g.tasks) {
      taskDot.set(t.id, key);
      tagIt(t, key);
    }
  }

  /* ---------- tags: one dot each, joined to what carries it ---------- */
  for (const [g, { area, at }] of tagged) {
    add({ id: `tag:${g}`, label: `#${g}`, kind: "tag", area, body: `Joins everything marked #${g}, whichever space it's in.`, open: { place: `tag:${g}` } });
    for (const a of at) link(`tag:${g}`, a, "tag");
  }

  /* ---------- notes: inside their task, part, project or section, else their space ---------- */
  const taskById = new Map(state.tasks.map((t) => [t.id, t]));
  for (const x of input.notes) {
    if (x.deleted_at) continue;
    const text = (x.body ?? "").trim();
    if (!text && !x.title) continue;
    let home: string | null = null;
    if (x.task_id) {
      const t = taskById.get(x.task_id);
      home = byId.has(`t:${x.task_id}`) ? `t:${x.task_id}` : (t?.routineId && routineDot.get(t.routineId)) || taskDot.get(x.task_id) || null;
    }
    if (!home && x.part_id && byId.has(`f:${x.part_id}`)) home = `f:${x.part_id}`;
    if (!home && x.project_id && byId.has(`p:${x.project_id}`)) home = `p:${x.project_id}`;
    if (!home && x.section_id && byId.has(`sec:${x.section_id}`)) home = `sec:${x.section_id}`;
    const space = x.space_id && byId.has(x.space_id) ? x.space_id : null;
    // A note that names a section ("Gold, Tue 8 Dec: ...") sits in it.
    if (!home && space) home = sectionFor(space, `${x.title ?? ""} ${firstLine(text)}`);
    if (!home) home = space ?? "me";
    add({
      id: `n:${x.id}`,
      label: clip(flat(x.title || firstLine(text)), 64) || "Note",
      kind: "note",
      area: areaOf(home),
      body: clip(text, 560),
      by: who(x.author),
      sort: NOTE_SORT[x.kind] ?? "Note",
      when: x.created_at ? dayOf(x.created_at) : null,
      feeling: x.feeling,
      open: space ? { place: x.section_id ? `list:${space}/${x.section_id}` : `list:${space}` } : x.kind === "day" ? { place: "journal" } : undefined,
    });
    link(home, `n:${x.id}`);
  }

  /* ---------- Claude's memory and skills, sent from the laptop ---------- */
  const brain = input.board?.brain;
  if (brain && (brain.memories.length || brain.skills.length)) {
    areas.push({ id: "claude", name: "Claude", color: CLAUDE_COLOR });
    add({ id: "claude", label: "Claude", kind: "area", area: "claude", body: "What Claude remembers about you and how you want things done, and the skills it runs for you." });
    link("me", "claude");
    const resolve = (home: string): string => {
      if (home === "claude") return "claude";
      if (home === "skills") {
        add({ id: "skills", label: "Claude's skills", kind: "group", area: "claude", body: "What Claude can run for you that doesn't belong to one space." });
        link("claude", "skills");
        return "skills";
      }
      if (home === "markets") return marketsId ?? tx?.id ?? "claude";
      const i = home.indexOf(":");
      const kind = home.slice(0, i);
      const rest = home.slice(i + 1);
      if (kind === "space") {
        const [name, ...path] = rest.split("/");
        const l = lists.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
        if (!l) return "claude";
        let at = l.id;
        let parent: string | null = null;
        for (const p of path) {
          const s = (l.sections ?? []).find((x) => x.name.trim().toLowerCase() === p.trim().toLowerCase() && (x.parentId ?? null) === parent);
          if (!s) break;
          at = `sec:${s.id}`;
          parent = s.id;
        }
        return at;
      }
      if (kind === "client") {
        const c = clients.find((x) => wordRe(rest).test(`${x.business ?? ""} ${x.name}`));
        return c ? `c:${c.id}` : tx?.id ?? "claude";
      }
      if (kind === "project") {
        const p = (state.projects ?? []).find((x) => x.name.toLowerCase().includes(rest.toLowerCase()));
        return p ? `p:${p.id}` : "claude";
      }
      return "claude";
    };
    for (const m of brain.memories) {
      const home = resolve(m.home);
      add({ id: `m:${m.id}`, label: m.title, kind: "memory", area: areaOf(home), body: m.body, sort: MEM_SORT[m.type] ?? "Memory", when: m.when });
      link(home, `m:${m.id}`);
    }
    for (const s of brain.skills) {
      const home = resolve(s.home);
      add({ id: `sk:${s.id}`, label: s.id, kind: "skill", area: areaOf(home), body: s.body });
      link(home, `sk:${s.id}`);
    }
    for (const m of brain.memories) for (const l of m.links) link(`m:${m.id}`, l, "link");
  }

  const memoryAt = brain?.built_at ?? null;
  if (!only) return { nodes, links, areas, memoryAt };

  // A space's own Brain: only what sits in that space, with the space at the centre.
  const keep = new Set(nodes.filter((n) => n.area === only).map((n) => n.id));
  return {
    nodes: nodes.filter((n) => keep.has(n.id)).map((n) => (n.up && !keep.has(n.up) ? { ...n, up: undefined } : n)),
    links: links.filter(([a, b]) => keep.has(a) && keep.has(b)),
    areas: areas.filter((a) => a.id === only),
    memoryAt,
  };
}
