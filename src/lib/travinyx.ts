// The Travinyx dashboard's numbers, worked out from the sales data the laptop pushes (scripts/sales.mts) and the
// calls David logs in the app. No React here, so it can be tested.
//
// Only four stages count once a market is at calls: Ready to call, Contacted, Talking, Client (David, 9 Dec).
// Leads found, Checked and TPS-cleared are not stages: what's missing before a firm is ready shows as warnings.

import { addDays, parseYmd, ymd } from "./dates";
import { followupsDue, tpsState, type Board, type Followup, type Lead, type LogEntry, type MarketGroup, type TxMarket } from "./salesCore";

/** A TPS/CTPS screen older than this many days stops counting (compliance brief: screen within 28 days of the call). */
export const TPS_DAYS = 28;
/** Calls a week David aims for. */
export const CALL_TARGET = 30;

export const CALL_STAGES = ["ready", "contacted", "talking", "client"] as const;
export type CallStage = (typeof CALL_STAGES)[number];
export const STAGE_NAME: Record<CallStage, string> = { ready: "Ready to call", contacted: "Contacted", talking: "Talking", client: "Client" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "8 Dec", or "5 Jan 2027" when it's not this year. */
export function shortDay(day: string, today: string): string {
  const d = parseYmd(day);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? base : `${base} ${d.getFullYear()}`;
}

/** The Monday of the week `day` falls in. */
export function mondayOf(day: string): string {
  const d = parseYmd(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}

/** The local day an ISO time falls on. */
export const dayOf = (iso: string) => ymd(new Date(iso));
/** The town from an area like "Salford (covers Eccles, Swinton)" or "Lytham, Lytham St Annes". */
export const townOf = (area: string) => area.split(/[,(]/)[0].trim();

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/* ---------- each firm in a market ---------- */

/** "h1" from the lead's market, or from its group, e.g. "Detailing, tint and valeting (H1)". */
export function marketId(l: Lead): string | null {
  return l.data.market ?? l.data.group.match(/\((H\d+)\)/i)?.[1].toLowerCase() ?? null;
}

/** The day the number was last screened against TPS and CTPS: a check done in the app first, then the laptop's. */
export function screenedOn(l: Lead): string | null {
  return l.tps ? l.tps_at : (l.data.screened_date ?? null);
}

/** The last day a screen done on `day` still counts. */
export const goodUntil = (day: string) => addDays(day, TPS_DAYS);

/**
 * Where a market firm is. The four call stages, or why it isn't ready yet:
 * tps (on the TPS/CTPS register, never call), screen (needs a TPS check, or its check ran out),
 * unchecked (found, not checked yet), out (can't be called, e.g. no number, or dropped without a call).
 */
export type FirmState = CallStage | "tps" | "screen" | "unchecked" | "out";

export function firmState(l: Lead, called: boolean, today: string): FirmState {
  if (l.stage === "won") return "client";
  if (l.stage === "talking" || l.stage === "proposal") return "talking";
  if (l.stage === "contacted") return "contacted";
  if (l.stage === "lost") return called ? "contacted" : "out";
  if (/^verify/i.test(l.data.verify ?? "")) return "unchecked";
  const tps = tpsState(l);
  if (tps === "listed") return "tps";
  if (!l.data.phone || !/^YES/i.test(l.data.call_ok)) return "out";
  const on = screenedOn(l);
  if (tps === "unscreened" || !on || today > goodUntil(on)) return "screen";
  return "ready";
}

export interface Firm {
  lead: Lead;
  market: string;
  state: FirmState;
  /** The last day its TPS check counts, when it has one. */
  until: string | null;
  /** The newest call or email logged for it in the app. */
  last: LogEntry | null;
}

/** Every lead found for a market, with where it is. */
export function marketFirms(leads: Lead[], log: LogEntry[], today: string): Firm[] {
  const last = new Map<string, LogEntry>();
  const called = new Set<string>();
  for (const e of log) {
    if (e.channel === "call") called.add(e.lead_id);
    const had = last.get(e.lead_id);
    if (!had || had.created_at < e.created_at) last.set(e.lead_id, e);
  }
  const out: Firm[] = [];
  for (const l of leads) {
    const market = marketId(l);
    if (!market) continue;
    const on = screenedOn(l);
    out.push({ lead: l, market, state: firmState(l, called.has(l.id), today), until: on ? goodUntil(on) : null, last: last.get(l.id) ?? null });
  }
  return out.sort((a, b) => b.lead.data.score - a.lead.data.score || a.lead.id.localeCompare(b.lead.id));
}

/* ---------- the warnings on Ready to call ---------- */

export interface Warnings {
  unchecked: number;
  screen: number;
  /** The first day a ready firm's TPS check runs out on. */
  runsOut: string | null;
  tps: number;
  /** Ready, but the 8 Dec check said "keep (low)": confirm they still trade. */
  confirm: number;
}

export const lowConfidence = (f: Firm) => /^keep \(low\)/i.test(f.lead.data.verify ?? "");

export function warningsOf(firms: Firm[]): Warnings {
  const ready = firms.filter((f) => f.state === "ready");
  return {
    unchecked: firms.filter((f) => f.state === "unchecked").length,
    screen: firms.filter((f) => f.state === "screen").length,
    runsOut: ready.map((f) => f.until).filter((d): d is string => !!d).sort()[0] ?? null,
    tps: firms.filter((f) => f.state === "tps").length,
    confirm: ready.filter(lowConfidence).length,
  };
}

/** The warnings in words, only the ones above zero. `stop` is red, `warn` amber, `info` plain. */
export function warningLines(w: Warnings, today: string): { key: keyof Warnings; text: string; tone: "stop" | "warn" | "info" }[] {
  const out: { key: keyof Warnings; text: string; tone: "stop" | "warn" | "info" }[] = [];
  if (w.unchecked) out.push({ key: "unchecked", text: `${w.unchecked} found, not checked yet`, tone: "warn" });
  if (w.screen) out.push({ key: "screen", text: `${w.screen} waiting for a TPS check`, tone: "warn" });
  if (w.runsOut) {
    const left = Math.round((parseYmd(w.runsOut).getTime() - parseYmd(today).getTime()) / 86400000);
    out.push({ key: "runsOut", text: `TPS checks run out on ${shortDay(w.runsOut, today)}`, tone: left <= 7 ? "warn" : "info" });
  }
  if (w.tps) out.push({ key: "tps", text: `${w.tps} on TPS, don't call`, tone: "stop" });
  if (w.confirm) out.push({ key: "confirm", text: `${w.confirm} to confirm still trading`, tone: "warn" });
  return out;
}

/* ---------- markets ---------- */

export interface MarketRow {
  m: TxMarket;
  counts: Record<CallStage, number>;
  firms: Firm[];
  warnings: Warnings;
}

/** The markets at calls, each with how many firms sit in each of the four stages now. */
export function marketRows(markets: TxMarket[], firms: Firm[]): MarketRow[] {
  const known = new Set(markets.map((m) => m.id));
  // A market whose call list reached the app before markets.json names it still shows, under its group's name.
  const extra = [...new Set(firms.map((f) => f.market))]
    .filter((id) => !known.has(id))
    .map((id): TxMarket => {
      const group = firms.find((f) => f.market === id)!.lead.data.group.replace(/\s*\(H\d+\)\s*/i, "");
      return { id, name: `${id.toUpperCase()} ${group}`.trim(), group: "calls", reach: 5 };
    });
  return [...markets.filter((m) => m.group === "calls"), ...extra].map((m) => {
    const mine = firms.filter((f) => f.market === m.id);
    const counts = { ready: 0, contacted: 0, talking: 0, client: 0 };
    for (const f of mine) if (f.state in counts) counts[f.state as CallStage]++;
    return { m, counts, firms: mine, warnings: warningsOf(mine) };
  });
}

/** The Markets page groups, furthest first. Research, Screened and Shortlisted only appear here, as groups. */
export const MARKET_GROUPS: { key: MarketGroup; title: string; about: string }[] = [
  { key: "calls", title: "At calls", about: "Being called now." },
  { key: "short", title: "Shortlisted", about: "Made the shortlist, then stopped." },
  { key: "park", title: "Screened", about: "Screened, then parked." },
  { key: "wait", title: "Research", about: "Waiting to be researched." },
  { key: "dropped", title: "Dropped after calls", about: "Called, then dropped." },
];

/* ---------- the numbers ---------- */

export interface Week {
  start: string;
  emails: number;
  calls: number;
}

export interface Numbers {
  week: Week;
  /** Every email and call so far: contact-log.csv plus what's been logged in the app since the last sync. */
  emails: number;
  calls: number;
  since: string | null;
  replies: number;
  /** The last 13 weeks, oldest first. */
  weeks: Week[];
  talking: { lead: Lead; on: string | null }[];
}

/** Logged in the app but not a contact: a follow-up David chose to skip. */
const notContact = (e: LogEntry) => e.outcome === "skipped";

export function numbers(board: Board | null, leads: Lead[], log: LogEntry[], today: string, weeksShown = 13): Numbers {
  const tx = board?.tx;
  const byWeek = new Map<string, [number, number]>(Object.entries(tx?.contacts.weeks ?? {}).map(([k, v]) => [k, [v[0], v[1]]]));
  let emails = tx?.contacts.emails ?? 0;
  let calls = tx?.contacts.calls ?? 0;
  let since = tx?.contacts.since ?? null;
  // Calls logged in the app reach contact-log.csv at the next laptop sync; until then they're added here.
  for (const e of log) {
    if (notContact(e) || (tx && e.created_at <= tx.built_at)) continue;
    const day = dayOf(e.created_at);
    const w = byWeek.get(mondayOf(day)) ?? [0, 0];
    if (e.channel === "call") {
      w[1]++;
      calls++;
    } else {
      w[0]++;
      emails++;
    }
    byWeek.set(mondayOf(day), w);
    if (!since || day < since) since = day;
  }
  const thisWeek = mondayOf(today);
  const weeks: Week[] = [];
  for (let i = weeksShown - 1; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i);
    const [e, c] = byWeek.get(start) ?? [0, 0];
    weeks.push({ start, emails: e, calls: c });
  }
  const talkedOn = new Map<string, string>();
  for (const e of log) if (e.outcome === "talked" && (talkedOn.get(e.lead_id) ?? "") < e.created_at) talkedOn.set(e.lead_id, e.created_at);
  const talking = leads
    .filter((l) => l.stage === "talking" || l.stage === "proposal")
    .map((lead) => ({ lead, on: talkedOn.has(lead.id) ? dayOf(talkedOn.get(lead.id)!) : null }))
    .sort((a, b) => (b.on ?? "").localeCompare(a.on ?? ""));
  return { week: weeks[weeks.length - 1], emails, calls, since, replies: tx?.contacts.replies ?? 0, weeks, talking };
}

/** Follow-ups whose day has passed: emails with no reply, and drafted first emails not sent yet. */
export function lateFollowups(board: Board | null, leads: Lead[], log: LogEntry[], today: string): (Followup & { sent: string | null; drafted: boolean; agency: boolean })[] {
  const meta = new Map((board?.followups ?? []).map((f) => [f.lead_id, f]));
  return followupsDue(board, leads, log, today)
    .filter((f) => f.due < today)
    .map((f) => {
      const b = meta.get(f.lead_id);
      return { ...f, sent: b?.sent ?? null, drafted: !!b?.drafted, agency: b?.kind === "agency" };
    });
}

/* ---------- what to do next ---------- */

export interface NextStep {
  id: string;
  title: string;
  /** The longer line on the Overview. */
  sub: string;
  /** The shorter line on the Home card. */
  short: string;
  /** Where it opens in the dashboard: "ready", "overview", "lead/<id>". */
  go: string;
  icon: "phone" | "mail" | "chat";
}

const list = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

export function nextSteps(opts: {
  rows: MarketRow[];
  late: ReturnType<typeof lateFollowups>;
  talking: Numbers["talking"];
  log: LogEntry[];
  today: string;
}): NextStep[] {
  const { rows, late, talking, log, today } = opts;
  const out: NextStep[] = [];

  const readyBy = rows.filter((r) => r.counts.ready > 0);
  const ready = readyBy.reduce((n, r) => n + r.counts.ready, 0);
  const runsOut = rows.map((r) => r.warnings.runsOut).filter((d): d is string => !!d).sort()[0];
  const screen = rows.reduce((n, r) => n + r.warnings.screen, 0);
  if (ready > 0) {
    const until = runsOut ? `TPS clear until ${shortDay(runsOut, today)}` : "TPS clear";
    out.push({
      id: "ready",
      title: `Call the ${ready} ${plural(ready, "firm that is", "firms that are")} ready`,
      sub: `${until}: ${readyBy.map((r) => `${r.counts.ready} in ${r.m.name}`).join(", ")}`,
      short: `${until}. ${readyBy.map((r) => `${r.counts.ready} ${r.m.name.split(" ")[0]}`).join(", ")}`,
      go: "ready",
      icon: "phone",
    });
  } else if (screen > 0) {
    out.push({
      id: "tps",
      title: `Check ${screen} ${plural(screen, "number", "numbers")} on TPSCheck`,
      sub: "They move to Ready to call once they're clear.",
      short: "Then they're ready to call",
      go: "ready",
      icon: "phone",
    });
  }

  const noReply = late.filter((f) => f.sent && !f.drafted);
  const drafted = late.filter((f) => f.drafted);
  if (noReply.length) {
    const who = noReply.every((f) => f.agency) ? plural(noReply.length, "partner agency", "partner agencies") : plural(noReply.length, "lead", "leads");
    const sentOn = noReply.map((f) => f.sent!).sort()[0];
    out.push({
      id: "followups",
      title: `Follow up the ${noReply.length} ${who}`,
      sub: `${list(noReply.map((f) => f.name))}. Emailed ${shortDay(sentOn, today)}, no reply`,
      short: `Emailed ${shortDay(sentOn, today)}, no reply yet`,
      go: "overview",
      icon: "mail",
    });
  } else if (drafted.length) {
    out.push({
      id: "drafts",
      title: `Send the ${drafted.length} drafted ${plural(drafted.length, "email", "emails")}`,
      sub: `${list(drafted.map((f) => f.name))}. Written, not sent yet`,
      short: "Written, not sent yet",
      go: "overview",
      icon: "mail",
    });
  }

  // Someone you talked to with no next step, or one that's gone past.
  const last = new Map<string, LogEntry>();
  for (const e of log) if ((last.get(e.lead_id)?.created_at ?? "") < e.created_at) last.set(e.lead_id, e);
  for (const t of talking) {
    const next = last.get(t.lead.id)?.next_date ?? null;
    if (next && next >= today) continue;
    const when = t.on ? `You talked on ${shortDay(t.on, today)}.` : "You talked.";
    out.push({
      id: `talk-${t.lead.id}`,
      title: `${t.lead.data.name}: set the next step`,
      sub: `${when} ${next ? `The next step was due ${shortDay(next, today)}.` : "No next step is logged."}`,
      short: `${when} ${next ? `Next step was due ${shortDay(next, today)}` : "No next step logged"}`,
      go: `lead/${t.lead.id}`,
      icon: "chat",
    });
  }
  return out.slice(0, 3);
}

/* ---------- a firm's call sheet ---------- */

/**
 * The call sheet's "before you dial" line, without the laptop's column names. A firm only gets a Call button once
 * call_ok says yes, so that check is already done here.
 */
export function beforeDial(text: string | undefined | null): string | null {
  if (!text) return null;
  const t = text
    .replace(/`/g, "")
    .replace(/\bcall_ok says yes\.\s*/i, "")
    .replace(/\bwhere voicemail_ok says yes\b/i, "where the call list says yes")
    .replace(/\s+/g, " ")
    .trim();
  return t || null;
}

/** The market's opener and questions with this firm's software filled in, and lines that don't apply left out. */
export function sheetFor(l: Lead, script: { opener: string; then: string[]; questions: [string, string][] } | null | undefined) {
  if (!script) return null;
  const sw = l.data.software;
  const fire = /fire|security/i.test(l.data.sub);
  return {
    opener: sw ? script.opener.replace(/\[[^\]]*Joblogic[^\]]*\]/i, `${sw}'s`) : script.opener,
    then: script.then.filter((t) => fire || !/^Fire and security/i.test(t)),
    questions: script.questions.map(([q, why]) => [sw ? q.replace(/\[software\]/gi, sw) : q, why] as [string, string]),
  };
}
