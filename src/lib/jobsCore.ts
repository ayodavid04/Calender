/**
 * The rules of the Jobs page: which jobs come first, which are left out, what's waiting on David and what has worked.
 * Plain data in and out, so it can be tested on its own. The jobs, the search rules and their wording come from the
 * laptop (C:/dev/job-search/cv/planner_sync.py), so nothing personal is written in this repo.
 */

import { addDays, parseYmd } from "./dates";

export type JobStatus = "To apply" | "Applied" | "Interview" | "Offer" | "Rejected" | "No reply" | "Skipped";
/** Where the pay sits: at or above his target, can reach it, not shown, low enough to be fine, or in between. */
export type Zone = "above" | "top" | "ask" | "covered" | "gap";

export interface JobData {
  found: string;
  title: string;
  co: string;
  place: string;
  where?: string | null;
  pay: string;
  payFull?: string | null;
  zone: Zone;
  left?: number | null;
  match?: "Strong" | "Stretch" | "Poor" | null;
  why?: string | null;
  cv?: string | null;
  lead?: string | null;
  gaps?: string | null;
  how?: string | null;
  url?: string | null;
  route: "agency" | "direct" | "unknown";
  /** The advert's closing date. */
  closes?: string | null;
  /** Something to sort out before applying, shown in amber. */
  check?: string | null;
  /** A reason not to put it in the top five. */
  hold?: string | null;
  /** A reason to leave it out altogether. */
  out?: string | null;
}

export interface AgencyData {
  name: string;
  say: string;
  cv?: string | null;
  /** 1 to 3 for the ones picked this week. */
  next?: number | null;
  /** The day it was first put on the list to register with. */
  listed?: string | null;
  order: number;
}

export interface BoardData {
  /** How the top five are picked, in words. */
  first: string;
  zones: { key: Zone; label: string; note?: string }[];
  rules: [string, string][];
  flag?: string | null;
  history: { when: string; title: string; text: string }[];
  /** When the list is ready: for a Sunday slot, and for a weekday one (the evening before). */
  lands?: { sunday: string; weekday: string };
  synced: string;
}

/** One row as the planner API sends it. `saved`: the laptop has it in the tracker. */
export interface JobRow {
  kind: "job" | "agency" | "board";
  id: string;
  status: string;
  on: string | null;
  iv: string | null;
  gone: boolean;
  saved: boolean;
  data: JobData | AgencyData | BoardData;
}

export interface Job extends JobData {
  id: string;
  status: JobStatus;
  /** Applied on. */
  on: string | null;
  /** The interview's date, or "yes" when the date isn't known. Kept after the job moves on to an outcome. */
  iv: string | null;
}

export interface Agency extends AgencyData {
  id: string;
  status: "" | "registered" | "swap";
  on: string | null;
}

/** An advert older than this has usually closed, so it drops out of the main list. */
export const FRESH_DAYS = 21;
const STALE_DAYS = 28;
const FIRST = 5;

/** The same id the laptop makes for a job with no link, so one typed in here matches its row in the tracker. */
export const manualId = (co: string, title: string) => `manual:${co.trim()}:${title.trim()}`.toLowerCase();

const ANALYST = /\b(data|bi|mi|business intelligence|power bi|reporting|performance|insights?)\b[^,(]*\banalyst\b|\bdata analyst\b|\bbi (developer|analyst)\b/i;
/** The job itself, with nothing in front of it: "Business Intelligence Analyst", not "Metering Data Analyst". */
const PLAIN = /^(junior )?(data|bi|power bi|business intelligence|mi|reporting)( & ai)? analyst/i;
const DATA = /analyst|\bdata\b|\bbi\b|\bmi\b|reporting|intelligence/i;
const DEVELOPER = /\b(developer|engineer|devops|architect)\b/i;
const NEVER = /customer (service|support)|\bsales\b|call cent|receptionist|\bsenior\b|\blead\b|\bprincipal\b|head of/i;

export const isSent = (j: Job) => j.status !== "To apply" && j.status !== "Skipped";
const closed = (j: Job, today: string) => !!j.closes && j.closes < today;
/** Found lately, or its closing date is still to come. */
export const isFresh = (j: Job, today: string) => !closed(j, today) && (j.found >= addDays(today, -FRESH_DAYS) || !!j.closes);

/** Why a job is left out, or null. */
export function leftOut(j: Job): string | null {
  if (j.out) return j.out;
  if (j.match === "Poor") return j.why || "a poor match";
  if (DEVELOPER.test(j.title) && !/\b(data|bi|sql|reporting|etl|analytics)\b/i.test(j.title)) return "a developer job, not Data Analyst or BI";
  if (NEVER.test(j.title)) return "a kind of job you don't apply for";
  return null;
}

const ZONE_RANK: Record<Zone, number> = { above: 0, top: 1, ask: 2, covered: 3, gap: 4 };
const MATCH_RANK = { Strong: 0, Stretch: 1, Poor: 2 };

/** Data Analyst or BI, a strong match, and the pay can reach the target or isn't shown. */
export const couldBeFirst = (j: Job) => j.match === "Strong" && !j.hold && ANALYST.test(j.title) && ZONE_RANK[j.zone] <= 2;

const byClosing = (today: string) => (a: Job, b: Job) => {
  const soon = addDays(today, 28);
  const key = (j: Job) => (j.closes && j.closes <= soon ? j.closes : "9");
  return key(a).localeCompare(key(b)) || ZONE_RANK[a.zone] - ZONE_RANK[b.zone] || (b.left ?? 0) - (a.left ?? 0) || Number(!PLAIN.test(a.title)) - Number(!PLAIN.test(b.title)) || b.found.localeCompare(a.found) || a.id.localeCompare(b.id);
};
const byFit = (a: Job, b: Job) =>
  Number(!DATA.test(a.title)) - Number(!DATA.test(b.title)) ||
  (a.match ? MATCH_RANK[a.match] : 3) - (b.match ? MATCH_RANK[b.match] : 3) ||
  (b.left ?? 0) - (a.left ?? 0) ||
  b.found.localeCompare(a.found) ||
  a.id.localeCompare(b.id);

export interface ToApply {
  first: Job[];
  rest: Job[];
  out: Job[];
  old: Job[];
}

/** Every job still to apply for, in exactly one of four groups. */
export function toApply(jobs: Job[], today: string): ToApply {
  const open = jobs.filter((j) => j.status === "To apply");
  const fresh = open.filter((j) => isFresh(j, today));
  const ok = fresh.filter((j) => !leftOut(j));
  const first = ok.filter(couldBeFirst).sort(byClosing(today)).slice(0, FIRST);
  return {
    first,
    rest: ok.filter((j) => !first.includes(j)).sort(byFit),
    out: fresh.filter((j) => !!leftOut(j)),
    old: open.filter((j) => !fresh.includes(j)).sort((a, b) => b.found.localeCompare(a.found)),
  };
}

/** The day the newest list was made. */
export const newestList = (jobs: Job[]) => jobs.reduce((d, j) => (j.status === "To apply" && j.found > d ? j.found : d), "");

/** Which day's list is for a slot: Sunday's own, or the evening of the weekday before. */
export function listDayFor(slot: string): string {
  const wd = parseYmd(slot).getDay();
  return wd === 0 ? slot : addDays(slot, wd === 1 ? -3 : -1);
}

/** Newest first, by the day they were sent. No date goes last. */
export function sentByDay(jobs: Job[]): [string, Job[]][] {
  const days = new Map<string, Job[]>();
  for (const j of jobs.filter(isSent)) days.set(j.on ?? "", [...(days.get(j.on ?? "") ?? []), j]);
  return [...days].sort(([a], [b]) => b.localeCompare(a));
}

/** Sent four weeks ago or more and still nothing written down. */
export const unanswered = (jobs: Job[], today: string) => jobs.filter((j) => j.status === "Applied" && !!j.on && j.on <= addDays(today, -STALE_DAYS));

/** Interviews that have happened with no outcome yet. */
export const interviewsDone = (jobs: Job[], today: string) => jobs.filter((j) => j.status === "Interview" && !!j.iv && j.iv !== "yes" && j.iv < today);

const ANALYST_CV = /data analyst|\bbi\b/i;
/** Up to three agencies to register with: this week's picks first, then the ones that place data people. */
export function toRegister(agencies: Agency[]): Agency[] {
  return agencies
    .filter((a) => !a.status)
    .sort((a, b) => (a.next ?? 99) - (b.next ?? 99) || Number(!ANALYST_CV.test(a.cv ?? "")) - Number(!ANALYST_CV.test(b.cv ?? "")) || a.order - b.order)
    .slice(0, 3);
}

export interface Tally {
  name: string;
  sent: number;
  interviews: number;
  rejected: number;
  silent: number;
}

const tally = (name: string, l: Job[]): Tally => ({
  name,
  sent: l.length,
  interviews: l.filter((j) => !!j.iv || j.status === "Interview").length,
  rejected: l.filter((j) => j.status === "Rejected").length,
  silent: l.filter((j) => j.status === "Applied" || j.status === "No reply").length,
});

export interface Working {
  lead: string;
  /** Sent, and how many of those have an outcome written down. */
  sent: number;
  known: number;
  route: Tally[];
  batch: Tally[];
  cv: Tally[];
}

export function working(jobs: Job[]): Working {
  const all = jobs.filter(isSent);
  const got = all.filter((j) => !!j.iv || j.status === "Interview");
  const perDay = new Map<string, number>();
  const cvs = new Map<string, Job[]>();
  for (const j of all) {
    if (j.on) perDay.set(j.on, (perDay.get(j.on) ?? 0) + 1);
    cvs.set(j.cv || "Not recorded", [...(cvs.get(j.cv || "Not recorded") ?? []), j]);
  }
  const many = (j: Job) => (perDay.get(j.on ?? "") ?? 0) >= 10;
  const viaAgency = got.length > 0 && got.every((j) => j.route === "agency");
  const lead = !all.length
    ? "Nothing sent yet."
    : viaAgency
      ? got.length === 1
        ? "The only interview recorded came through an agency."
        : got.length === 2
          ? "Both your interviews came through agencies."
          : `All ${got.length} interviews came through agencies.`
      : `${got.length || "No"} interview${got.length === 1 ? "" : "s"} from ${all.length} sent.`;
  const some = (l: Tally[]) => l.filter((t) => t.sent > 0);
  return {
    lead,
    sent: all.length,
    known: all.filter((j) => j.status !== "Applied").length,
    route: some([
      tally("Through an agency", all.filter((j) => j.route === "agency")),
      tally("Straight to the employer", all.filter((j) => j.route === "direct")),
      tally("Not recorded", all.filter((j) => j.route === "unknown")),
    ]),
    batch: some([
      tally("10 or more in a day", all.filter((j) => j.on && many(j))),
      tally("Fewer than 10 in a day", all.filter((j) => j.on && !many(j))),
      tally("No date recorded", all.filter((j) => !j.on)),
    ]),
    cv: [...cvs].map(([name, l]) => tally(name, l)).sort((a, b) => Number(a.name === "Not recorded") - Number(b.name === "Not recorded") || b.sent - a.sent),
  };
}
