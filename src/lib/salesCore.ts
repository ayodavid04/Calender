// Travinyx sales: the logic behind the Sales page, kept free of React so it can be tested.
// The leads come from prospects/ops/leads-master.csv (pushed by scripts/sales.mts). The channel rules
// here follow prospects/ops/compliance-brief.md: a lead is only called after its number is screened
// against TPS/CTPS, and a company matched on name only ("corporate (probable)") is held for email and DMs.

export type Stage = "new" | "contacted" | "talking" | "proposal" | "won" | "lost";
/** Where a lead can be moved to by hand. The stored ids stay as they were; these are the names David sees. */
export const STAGES: { id: Stage; title: string }[] = [
  { id: "won", title: "Client" },
  { id: "proposal", title: "Quote sent" },
  { id: "talking", title: "Talking" },
  { id: "contacted", title: "Outreach" },
  { id: "new", title: "Leads" },
  { id: "lost", title: "Parked" },
];

/**
 * The Sales page's stages, raw to finished read bottom up (8 Dec 2026, David): Clients, Talking, Outreach, Ready, Leads.
 * One list of leads, filtered by where each one is. Ready isn't stored: it's a new lead whose number is cleared to call.
 */
export type View = "clients" | "talking" | "outreach" | "ready" | "leads" | "parked";
export function viewOf(l: Lead): View {
  if (l.stage === "won") return "clients";
  if (l.stage === "talking" || l.stage === "proposal") return "talking";
  if (l.stage === "contacted") return "outreach";
  if (l.stage === "lost") return "parked";
  return callGate(l) === "ok" ? "ready" : "leads";
}

export interface LeadData {
  kind: "lead" | "agency";
  name: string;
  group: string;
  sub: string;
  area: string;
  score: number;
  problem: string;
  phone: string;
  email: string;
  website: string;
  call_window: string;
  call_ask_for: string;
  call_opener: string;
  call_question: string;
  call_ok: string;
  email_ok: string;
  dm_ok: string;
  subscriber_type: string;
  tps_ctps_result: string;
  lost_reason?: string;
}

export interface Lead {
  id: string;
  stage: Stage;
  /** The TPS/CTPS check done in the app. */
  tps: "clear" | "listed" | null;
  tps_at: string | null;
  data: LeadData;
}

export interface LogEntry {
  id: string;
  lead_id: string;
  channel: "call" | "email";
  outcome: string;
  note: string | null;
  next_date: string | null;
  created_at: string;
}

export interface Board {
  /** When the laptop worked this out. */
  at: string;
  followups: { lead_id: string; name: string; what: string; due: string; since: string }[];
  waiting: { id: string; title: string; detail: string; tone: "go" | "warn"; file?: string }[];
  markets: { name: string; segment?: string; uk: string; ie: string; pass_uk?: string; note?: string; file?: string; sample?: boolean }[];
  agents: { id: string; name: string; does: string; last_ran: string | null; made: string; waiting?: string }[];
}

export const OUTCOMES = ["no answer", "voicemail", "gatekeeper", "talked", "not interested", "call back"] as const;

/** What a logged call does to a lead's stage (the Worker applies the same rule). */
export function stageAfter(stage: Stage, outcome: string): Stage {
  const to: Partial<Record<string, Stage>> = {
    talked: "talking",
    "not interested": "lost",
    "no answer": "contacted",
    voicemail: "contacted",
    gatekeeper: "contacted",
    "call back": "contacted",
    sent: "contacted",
  };
  const next = to[outcome];
  if (!next) return stage;
  if (next === "lost") return stage === "won" ? stage : "lost";
  return stage === "new" || stage === "contacted" ? next : stage;
}

/* ---------- channels ---------- */

export type Gate = "ok" | "screen" | "held" | "no";

/** The TPS/CTPS state: the app's own check first, then what the CSV says from earlier screening. */
export function tpsState(l: Lead): "clear" | "listed" | "unscreened" {
  if (l.tps) return l.tps;
  const r = l.data.tps_ctps_result;
  if (!r || /unscreened/i.test(r)) return "unscreened";
  if (/do not call/i.test(r) || /\bTPS REGISTERED\b|\bCTPS REGISTERED\b/.test(r)) return "listed";
  if (/clear|TPS not registered; CTPS not registered/i.test(r)) return "clear";
  return "unscreened";
}

export function callGate(l: Lead): Gate {
  if (!/^YES/i.test(l.data.call_ok) || !l.data.phone) return "no";
  const t = tpsState(l);
  return t === "clear" ? "ok" : t === "listed" ? "no" : "screen";
}

/** Email and DMs: only to a confirmed company. A name match alone is held until Companies House confirms it. */
export function writtenGate(l: Lead, channel: "email" | "dm"): Gate {
  const v = channel === "email" ? l.data.email_ok : l.data.dm_ok;
  if (!/^YES/i.test(v)) return "no";
  if (l.data.kind === "agency") return "ok";
  return /confirmed/i.test(l.data.subscriber_type) ? "ok" : "held";
}

/* ---------- call windows ---------- */

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const mins = (h: string, m: string) => Number(h) * 60 + Number(m);

/** "Tue-Thu 10:00-11:30 or 14:00-16:00" -> days [2,3,4] and two time ranges. Days null when none are named. */
export function parseWindow(text: string): { days: number[] | null; ranges: [number, number][] } {
  const t = text.toLowerCase();
  const ranges = [...t.matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)].map((m) => [mins(m[1], m[2]), mins(m[3], m[4])] as [number, number]);
  const d = t.match(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\s*-\s*(mon|tue|wed|thu|fri|sat|sun)[a-z]*/);
  let days: number[] | null = null;
  if (d) {
    const a = DAYS.indexOf(d[1]);
    const b = DAYS.indexOf(d[2]);
    days = [];
    for (let i = a; ; i = (i + 1) % 7) {
      days.push(i);
      if (i === b) break;
    }
  }
  return { days, ranges };
}

/** Whether the lead's best time overlaps the block. null when the lead has no window written down. */
export function fitsBlock(window: string, weekday: number, from: number, to: number): boolean | null {
  const w = parseWindow(window);
  if (!w.ranges.length) return null;
  if (w.days && !w.days.includes(weekday)) return false;
  return w.ranges.some(([a, b]) => a < to && b > from);
}

/* ---------- the call list ---------- */

export interface CallPick {
  lead: Lead;
  fits: boolean | null;
  /** A call-back the owner asked for, due today or earlier. */
  callBack: string | null;
}

/** Latest log entry for each lead. */
export function lastLog(log: LogEntry[]): Map<string, LogEntry> {
  const out = new Map<string, LogEntry>();
  for (const e of log) {
    const had = out.get(e.lead_id);
    if (!had || had.created_at < e.created_at) out.set(e.lead_id, e);
  }
  return out;
}

/**
 * Up to `max` leads for a call block: call-backs that are due first, then leads never called whose best time
 * fits the block, by score. Leads already called today, lost, or not allowed to be called are left out.
 */
export function pickCalls(leads: Lead[], log: LogEntry[], today: string, weekday: number, block: { from: number; to: number } | null, max = 15): CallPick[] {
  const last = lastLog(log);
  const picks: (CallPick & { rank: number })[] = [];
  for (const l of leads) {
    if (l.data.kind !== "lead" || callGate(l) === "no") continue;
    const e = last.get(l.id);
    if (e && e.created_at.slice(0, 10) === today) continue;
    const callBack = e?.outcome === "call back" && e.next_date && e.next_date <= today ? e.next_date : null;
    if (!callBack && l.stage !== "new") continue;
    const fits = block ? fitsBlock(l.data.call_window, weekday, block.from, block.to) : null;
    const rank = callBack ? 0 : fits === true ? 1 : fits === null ? 2 : 3;
    picks.push({ lead: l, fits, callBack, rank });
  }
  picks.sort((a, b) => a.rank - b.rank || b.lead.data.score - a.lead.data.score || a.lead.data.name.localeCompare(b.lead.data.name));
  return picks.slice(0, max).map((p) => ({ lead: p.lead, fits: p.fits, callBack: p.callBack }));
}

/* ---------- follow-ups ---------- */

export interface Followup {
  lead_id: string;
  name: string;
  what: string;
  due: string;
}

/**
 * Follow-ups due by `today`: the laptop's list (from the CSVs), less any already logged in the app since,
 * plus call-backs and follow-up dates set in the app.
 */
export function followupsDue(board: Board | null, leads: Lead[], log: LogEntry[], today: string): Followup[] {
  const byId = new Map(leads.map((l) => [l.id, l]));
  const last = lastLog(log);
  const out: Followup[] = [];
  for (const f of board?.followups ?? []) {
    const lead = byId.get(f.lead_id);
    if (lead && (lead.stage === "lost" || lead.stage === "won")) continue;
    const e = last.get(f.lead_id);
    if (e && e.created_at.slice(0, 10) >= f.since) continue;
    if (f.due <= today) out.push({ lead_id: f.lead_id, name: f.name, what: f.what, due: f.due });
  }
  for (const e of last.values()) {
    if (!e.next_date || e.next_date > today || e.outcome !== "call back") continue;
    const lead = byId.get(e.lead_id);
    if (!lead || lead.stage === "lost" || lead.stage === "won" || out.some((o) => o.lead_id === e.lead_id)) continue;
    out.push({ lead_id: e.lead_id, name: lead.data.name, what: "Call back, as they asked", due: e.next_date });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/** Whole days from `due` to `today` (positive when late). */
export function daysLate(due: string, today: string): number {
  return Math.round((Date.parse(today) - Date.parse(due)) / 86400000);
}
