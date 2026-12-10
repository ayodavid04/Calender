// Travinyx sales, from the laptop: feeds the planner's Sales page and brings what David logs there back into the CSVs.
//
//   npx -y tsx C:/dev/planner/scripts/sales.mts sync         bring calls and TPS checks down, then push leads and the board up
//   npx -y tsx C:/dev/planner/scripts/sales.mts sync --dry   show what would change, write and send nothing
//   npx -y tsx C:/dev/planner/scripts/sales.mts sync --dump out.json   write what the app would get, no API call (for testing)
//
// Always run by hand, never on a timer (David, 3 Dec: no auto sync after the Supabase egress blocks).
// The Travinyx dashboard's part of the board (tx) comes from market/markets.json, the call lists and call sheets in
// market/validation/, contact-log.csv, and Claude's memory files for the Content and Websites pages.
//
// Down (first, so the board pushed after it is current):
//   calls and follow-ups logged in the app  -> appended to prospects/ops/contact-log.csv
//   TPS/CTPS checks done in the app         -> tps_ctps_result + screened_date in prospects/ops/leads-master.csv
// Up:
//   leads-master.csv rows, plus the agencies already drafted or contacted from agencies-master.csv
//   the board: follow-ups due, things waiting on David, markets (prospects/ops/market/*.md), agents
//
// The page's stage (pipeline column) belongs to the app: a push sets it only the first time a lead arrives.
// A copy of each CSV is saved in .sales-sync/ before it's written.

import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = "C:/dev/planner";
const ops = "C:/dev/prospects/ops";
const LEADS = `${ops}/leads-master.csv`;
const AGENCIES = `${ops}/agencies-master.csv`;
const CONTACT_LOG = `${ops}/contact-log.csv`;
const MARKET_DIR = `${ops}/market`;
const VALIDATION = `${MARKET_DIR}/validation`;
/** The market list for the Travinyx dashboard: name, how far each got, who it's for and why it stopped. */
const MARKETS_FILE = `${MARKET_DIR}/markets.json`;
const MEMORY_DIR = "C:/Users/ayoda/.claude/projects/C--dev/memory";
const BRIEF = `${ops}/compliance-brief.md`;
const SPEC = "plans/2026-12-03-industry-offer-research-SPEC.md";
const PARTS = "C:/dev/travinyx/marketing/leads/batches/parts";
const BACKUP = `${root}/.sales-sync`;

const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);

async function svc<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`${env.PLANNER_API_URL}/svc/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-svc-secret": env.PLANNER_SVC_SECRET },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `planner API ${res.status}`);
  return (await res.json()) as T;
}

const args = process.argv.slice(2);
const dry = args.includes("--dry");

/* ---------- CSV, kept byte-compatible with the files as they are ---------- */

interface Csv {
  bom: boolean;
  eol: string;
  header: string[];
  rows: Record<string, string>[];
}

function parseCsv(text: string): Csv {
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      out.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) row.push(field), out.push(row);
  const [header, ...body] = out.filter((r) => r.length > 1 || r[0] !== "");
  return { bom, eol, header, rows: body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]))) };
}

const cell = (v: string) => (/[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
function writeCsv(path: string, csv: Csv) {
  mkdirSync(BACKUP, { recursive: true });
  copyFileSync(path, join(BACKUP, `${path.split("/").pop()!.replace(".csv", "")}-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`));
  const lines = [csv.header, ...csv.rows.map((r) => csv.header.map((h) => r[h] ?? ""))].map((r) => r.map(cell).join(","));
  writeFileSync(path, (csv.bom ? "\uFEFF" : "") + lines.join(csv.eol) + csv.eol, "utf8");
}

const readCsv = (path: string) => parseCsv(readFileSync(path, "utf8"));

/** Adds rows to the end of a log without rewriting what's there, using the line ending its last line uses. */
function appendRows(path: string, header: string[], rows: Record<string, string>[]) {
  mkdirSync(BACKUP, { recursive: true });
  copyFileSync(path, join(BACKUP, `${path.split("/").pop()!.replace(".csv", "")}-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`));
  const raw = readFileSync(path, "utf8");
  const eol = raw.endsWith("\r\n") ? "\r\n" : "\n";
  const lead = raw.endsWith("\n") ? "" : eol;
  appendFileSync(path, lead + rows.map((r) => header.map((h) => cell(r[h] ?? "")).join(",")).join(eol) + eol, "utf8");
}

/* ---------- helpers ---------- */

const londonDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const londonHour = (iso: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hour12: false }).format(new Date(iso)));
const partOfDay = (iso: string) => (londonHour(iso) < 12 ? "morning" : londonHour(iso) < 17 ? "afternoon" : "evening");
const today = londonDate(new Date().toISOString());
const shortDate = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" }).format(new Date(ms));
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}...` : s);

function newest(dir: string, match: RegExp): { ms: number; n: number } | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => match.test(f));
  if (!files.length) return null;
  return { ms: Math.max(...files.map((f) => statSync(join(dir, f)).mtimeMs)), n: files.length };
}

/* ---------- down: the app's calls and TPS checks into the CSVs ---------- */

interface OutLog {
  id: string;
  lead_id: string;
  channel: string;
  outcome: string;
  note: string | null;
  next_date: string | null;
  created_at: string;
}

async function down(leads: Csv, agencies: Csv, contactLog: Csv) {
  const out = await svc<{ log: OutLog[]; tps: { id: string; tps: string | null; tps_at: string | null }[] }>("sales-out");
  const byId = new Map([...leads.rows, ...agencies.rows].map((r) => [r.id, r]));

  let n = Math.max(0, ...contactLog.rows.map((r) => Number(r.attempt_id.replace(/\D/g, "")) || 0));
  const added: Record<string, string>[] = [];
  for (const e of out.log) {
    const r = byId.get(e.lead_id);
    const tps = r?.tps_ctps_result ?? "";
    const basis =
      e.channel === "call"
        ? tps
          ? `phone; TPS/CTPS: ${tps}`
          : "phone; TPS/CTPS check not recorded"
        : /corporate/i.test(r?.subscriber_type ?? "")
          ? "corporate subscriber (PECR); ID and opt-out included"
          : "check: not a confirmed corporate subscriber";
    added.push({
      attempt_id: `A${String(++n).padStart(4, "0")}`,
      lead_id: e.lead_id,
      business: r?.name ?? "",
      lead_type: r?.group ?? r?.type ?? "",
      date: londonDate(e.created_at),
      time: partOfDay(e.created_at),
      channel: e.channel,
      compliance_basis: basis,
      outcome: e.outcome,
      qualified: "",
      notes: `${e.note ?? ""}${e.note ? " " : ""}(logged in the planner)`,
      next_action: e.outcome === "call back" ? "call back, as they asked" : "",
      next_date: e.next_date ?? "",
    });
  }

  for (const t of out.tps) {
    const r = leads.rows.find((x) => x.id === t.id);
    if (!r) continue;
    if (t.tps === "clear") r.tps_ctps_result = `TPS/CTPS clear per David (planner check ${t.tps_at})`;
    else if (t.tps === "listed") {
      r.tps_ctps_result = `TPS/CTPS REGISTERED per David (planner check ${t.tps_at}) - DO NOT CALL`;
      r.call_ok = `NO (TPS/CTPS registered ${t.tps_at})`;
    } else r.tps_ctps_result = "";
    r.screened_date = t.tps_at ?? "";
  }

  console.log(`Down: ${out.log.length} logged contact(s) for contact-log.csv, ${out.tps.length} TPS check(s) for leads-master.csv`);
  for (const e of out.log) console.log(`  ${e.lead_id} ${e.channel} ${e.outcome}${e.note ? `: ${clip(e.note, 60)}` : ""}`);
  if (dry) return;
  if (added.length) appendRows(CONTACT_LOG, contactLog.header, added);
  contactLog.rows.push(...added);
  if (out.tps.length) writeCsv(LEADS, leads);
  if (out.log.length || out.tps.length) await svc("sales-exported", { log_ids: out.log.map((e) => e.id), tps_ids: out.tps.map((t) => t.id) });
}

/* ---------- up: leads and the board ---------- */

/** "Detailing, tint and valeting (H1)" -> "h1". */
const marketOf = (group: string) => group.match(/\((H\d+)\)/i)?.[1].toLowerCase() ?? null;
const digits = (s: string) => s.replace(/\D/g, "");

/** Each market's call list (market/validation/call-list-h1.csv ...): the 8 Dec check and the software, found by phone or name. */
function callLists() {
  const byKey = new Map<string, Record<string, string>>();
  if (!existsSync(VALIDATION)) return byKey;
  for (const f of readdirSync(VALIDATION).filter((x) => /^call-list-h\d+\.csv$/i.test(x))) {
    for (const r of readCsv(`${VALIDATION}/${f}`).rows) {
      if (r.phone) byKey.set(`p:${digits(r.phone)}`, r);
      if (r.business) byKey.set(`n:${r.business.toLowerCase()}`, r);
    }
  }
  return byKey;
}

function leadRows(leads: Csv, agencies: Csv) {
  const out: { id: string; stage: string; data: Record<string, unknown> }[] = [];
  const lists = callLists();
  for (const r of leads.rows) {
    if (!r.id) continue;
    const market = marketOf(r.group);
    const cl = market ? (lists.get(`p:${digits(r.phone)}`) ?? lists.get(`n:${r.name.toLowerCase()}`)) : undefined;
    let stage = "new";
    let lost: string | undefined;
    if (/letting/i.test(r.group)) (stage = "lost"), (lost = "Market dropped 4 Nov: 17 called, 0 bought");
    else if (/not a fit/i.test(r.status)) (stage = "lost"), (lost = "Not a fit");
    else if (/skipped/i.test(r.status)) (stage = "lost"), (lost = "Problem already fixed");
    else if (/sent/i.test(r.status)) stage = "contacted";
    out.push({
      id: r.id,
      stage,
      data: {
        kind: "lead",
        name: r.name,
        group: r.group,
        sub: r.sub,
        area: r.area,
        score: Number(r.current_score || r.score) || 0,
        problem: r.problem,
        phone: r.phone,
        email: r.email,
        website: r.website,
        call_window: r.call_window,
        call_ask_for: r.call_ask_for,
        call_opener: r.call_opener,
        call_question: r.call_question,
        call_ok: r.call_ok,
        email_ok: r.email_ok,
        dm_ok: r.dm_ok,
        subscriber_type: r.subscriber_type,
        tps_ctps_result: r.tps_ctps_result,
        ...(lost ? { lost_reason: lost } : {}),
        // Only when there is something, so leads without them don't change and get sent to every device again.
        ...(r.screened_date ? { screened_date: r.screened_date } : {}),
        ...(market ? { market } : {}),
        ...(cl?.verify_status ? { verify: cl.verify_status } : {}),
        ...(cl?.software_used ? { software: cl.software_used } : {}),
      },
    });
  }
  // Agencies join the pipeline once a first touch is drafted or sent.
  for (const r of agencies.rows) {
    if (!r.id || !/sent|drafted/i.test(r.status)) continue;
    out.push({
      id: r.id,
      stage: /sent/i.test(r.status) ? "contacted" : "new",
      data: {
        kind: "agency",
        name: r.name,
        group: "Agency partner",
        sub: cap(r.type.replace(/_/g, " ")),
        area: r.area,
        score: Number(r.score) || 0,
        problem: r.angle,
        phone: r.phone,
        email: r.email,
        website: r.website,
        call_window: "",
        call_ask_for: "",
        call_opener: "",
        call_question: "",
        call_ok: r.call_ok,
        email_ok: r.email_ok,
        dm_ok: "NO",
        subscriber_type: r.subscriber_type,
        tps_ctps_result: "",
      },
    });
  }
  return out;
}

function followups(leads: Csv, agencies: Csv, contactLog: Csv) {
  const lastContact = new Map<string, string>();
  for (const r of contactLog.rows) if (r.date > (lastContact.get(r.lead_id) ?? "")) lastContact.set(r.lead_id, r.date);
  const out: { lead_id: string; name: string; what: string; due: string; since: string; kind: "agency" | "lead"; sent: string | null; drafted: boolean }[] = [];
  for (const r of agencies.rows) {
    if (!/sent|drafted/i.test(r.status) || !r.next_date) continue;
    const drafted = /drafted/i.test(r.status);
    const sent = lastContact.get(r.id) ?? null;
    const what = drafted ? "Partner agency. First email written, not sent yet" : `Partner agency. Emailed ${sent ? shortDate(Date.parse(sent)) : "earlier"}, no reply`;
    out.push({ lead_id: r.id, name: r.name, what, due: r.next_date, since: sent ?? r.next_date, kind: "agency", sent: drafted ? null : sent, drafted });
  }
  for (const r of leads.rows) {
    if (!r.next_date || !r.status || /letting/i.test(r.group) || /not a fit|skipped/i.test(r.status)) continue;
    const sent = lastContact.get(r.id) ?? null;
    out.push({ lead_id: r.id, name: r.name, what: clip(cap(r.next_action), 140), due: r.next_date, since: sent ?? r.next_date, kind: "lead", sent, drafted: false });
  }
  return out;
}

const LONGLIST: { name: string; slug: string }[] = [
  { name: "Automotive aftermarket", slug: "automotive" },
  { name: "Garages, mechanics, MOT", slug: "garages" },
  { name: "Used car dealers", slug: "used-car-dealers" },
  { name: "Beauty and aesthetics", slug: "beauty" },
  { name: "Health clinics", slug: "health-clinics" },
  { name: "Specialist home improvement", slug: "home-improvement" },
  { name: "Trades", slug: "trades" },
  { name: "Property maintenance and block management", slug: "property-maintenance" },
  { name: "Cleaning", slug: "cleaning" },
  { name: "Professional services", slug: "professional-services" },
  { name: "Food and events", slug: "food-events" },
  { name: "Education and childcare", slug: "education" },
  { name: "Moving and logistics", slug: "moving" },
  { name: "Small e-commerce and makers", slug: "ecommerce" },
  { name: "Analysis offer (all industries)", slug: "analysis-offer" },
];

/** Reads a market file written to the spec's output template. */
function readMarket(file: string) {
  const t = readFileSync(file, "utf8");
  const uk = t.match(/Verdict UK:\s*([A-Za-z]+)/)?.[1] ?? "Done";
  const ie = t.match(/Verdict IE:\s*([A-Za-z]+)/)?.[1] ?? "Done";
  const segment = t.match(/Segment researched:\s*([^\n]+?)(?:\s+because\b|\n|$)/)?.[1];
  const code = (s: string | undefined) => (!s ? "-" : /^pass/i.test(s) ? "p" : /^unknown/i.test(s) ? "u" : /^fail/i.test(s) ? "f" : "-");
  const tests = ["Owner pain", "Gap", "Reach", "First job", "Momentum"].map((name) => {
    const m = t.match(new RegExp(`\\d\\s+${name}\\s+(\\S+)\\s+(\\S+)`, "i"));
    return code(m?.[1]);
  });
  return { uk: cap(uk.toLowerCase()), ie: cap(ie.toLowerCase()), segment, pass_uk: tests.join("") };
}

function markets() {
  const out: Record<string, unknown>[] = [];
  for (const m of LONGLIST) {
    const file = [`${MARKET_DIR}/${m.slug}.md`, `${MARKET_DIR}/screen-${m.slug}.md`].find(existsSync);
    if (file) out.push({ name: m.name, ...readMarket(file), file: file.replace("C:/dev/prospects/ops/", "") });
    else out.push({ name: m.name, uk: "Waiting", ie: "Waiting", note: m.slug === "automotive" ? "The pilot: not run yet" : "Not researched yet" });
  }
  out.push({ name: "Letting agents", uk: "Dropped", ie: "Dropped", note: "17 called, 10 had a system, 0 bought (4 Nov)" });
  out.push({ name: "Fire doors, subcontractor compliance, gritting", uk: "Dropped", ie: "Dropped", note: "Cheap tools already exist (4 Nov)" });
  return out;
}

function waiting(leads: Csv) {
  const out: { id: string; title: string; detail: string; tone: "go" | "warn"; file?: string }[] = [];
  if (!existsSync(`${MARKET_DIR}/automotive.md`))
    out.push({ id: "pilot", tone: "go", title: "Automotive market pilot needs your go", detail: "The spec is ready. One research agent run, with its cost measured before anything else runs.", file: SPEC });
  const live = leads.rows.filter((r) => !/letting/i.test(r.group) && !/not a fit|skipped/i.test(r.status));
  const unscreened = live.filter((r) => /^YES/i.test(r.call_ok) && r.phone && !/clear|registered/i.test(r.tps_ctps_result)).length;
  if (unscreened)
    out.push({ id: "tps", tone: "warn", title: `${unscreened} callable numbers aren't screened yet`, detail: "Check each against TPS and CTPS before calling it. Mark the result on its call card and it turns green." });
  const probable = live.filter((r) => /probable/i.test(r.subscriber_type) && (/^YES/i.test(r.email_ok) || /^YES/i.test(r.dm_ok))).length;
  if (probable)
    out.push({ id: "probable", tone: "warn", title: `${probable} companies marked email or DM OK on a name match only`, detail: "This page holds them. Confirm each on Companies House to free them up; leads-master.csv still says OK." });
  if (existsSync(BRIEF) && !/ireland|irish/i.test(readFileSync(BRIEF, "utf8")))
    out.push({ id: "ireland", tone: "warn", title: "No Irish rules in the compliance brief", detail: "No Irish contact until that section is written and checked against the Irish regulator's own guidance." });
  return out;
}

function agents(leads: Csv, agencies: Csv) {
  const market = newest(MARKET_DIR, /\.md$/);
  const leadParts = newest(PARTS, /_leads_\d+\.jsonl$/);
  const agencyParts = newest(PARTS, /_agencies_\d+\.jsonl$/);
  const batches = newest(`${ops}/plans`, /agency-batch-\d+\.md$/);
  const drafted = agencies.rows.filter((r) => /drafted/i.test(r.status)).length;
  return [
    {
      id: "travinyx-market-scout",
      name: "Market research",
      does: "Researches one industry against the four offers, UK and Ireland apart",
      last_ran: market ? shortDate(market.ms) : null,
      made: market ? `${market.n} market file${market.n === 1 ? "" : "s"}` : "Nothing yet",
      ...(existsSync(`${MARKET_DIR}/automotive.md`) ? {} : { waiting: "Waiting on your go" }),
    },
    {
      id: "travinyx-lead-scout",
      name: "Lead finder",
      does: "Finds and checks local businesses in one area",
      last_ran: leadParts ? shortDate(leadParts.ms) : null,
      made: `${leads.rows.length} leads in leads-master.csv`,
    },
    {
      id: "travinyx-agency-scout",
      name: "Agency finder",
      does: "Finds small agencies for white-label work",
      last_ran: agencyParts ? shortDate(agencyParts.ms) : null,
      made: `${agencies.rows.length} agencies`,
    },
    {
      id: "agency-pipeline",
      name: "Weekly agency run",
      does: "Drafts first touches and follow-ups on Tuesdays. Never sends",
      last_ran: batches ? shortDate(batches.ms) : null,
      made: batches ? `${batches.n} batch file${batches.n === 1 ? "" : "s"}${drafted ? `, ${drafted} drafted, not sent` : ""}` : "Nothing yet",
      ...(drafted ? { waiting: `${drafted} drafts to send` } : {}),
    },
  ];
}

/* ---------- the Travinyx dashboard ---------- */

/** The Monday (YYYY-MM-DD) of the week a day falls in. */
function mondayOf(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** contact-log.csv per week, for the chart and the totals. The app adds calls logged since this was built. */
function contacts(contactLog: Csv) {
  const weeks: Record<string, [number, number]> = {};
  let emails = 0;
  let calls = 0;
  let replies = 0;
  const rows = contactLog.rows.filter((r) => r.date && !/^skipped$/i.test(r.outcome));
  for (const r of rows) {
    const w = (weeks[mondayOf(r.date)] ??= [0, 0]);
    if (r.channel === "call") {
      w[1]++;
      calls++;
    } else {
      w[0]++;
      emails++;
    }
    if (/repl/i.test(r.outcome)) replies++;
  }
  return { weeks, emails, calls, replies, since: rows.map((r) => r.date).sort()[0] ?? null };
}

/** markets.json, each market given the firms left off at its check (validation/held-and-removed.csv). */
function txMarkets() {
  if (!existsSync(MARKETS_FILE)) return [];
  const list = JSON.parse(readFileSync(MARKETS_FILE, "utf8")) as { id: string; name: string; group: string; reach: number; seg?: string; test?: string; verdict?: string }[];
  const leftFile = `${VALIDATION}/held-and-removed.csv`;
  const left = existsSync(leftFile) ? readCsv(leftFile).rows : [];
  return list.map((m) => {
    const off = left.filter((r) => r.hypothesis.toLowerCase() === m.id).map((r) => ({ name: r.business, reason: clip(cap(r.reason), 120) }));
    return { ...m, ...(off.length ? { left_off: off } : {}) };
  });
}

/** The opener, what to say next, the questions and the note before dialling, from a market's call sheet. */
function readScript(file: string) {
  if (!existsSync(file)) return null;
  const t = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const opener = t.match(/## Opener\n+>\s*(.+)/)?.[1] ?? "";
  const after = (t.split(/## Opener\n+>.*\n/)[1] ?? "").split(/\n## /)[0];
  const then = after.split("\n").map((s) => s.trim()).filter(Boolean);
  const questions = [...t.matchAll(/^\|\s*(\d+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/gm)].map((m) => [m[2], m[3]] as [string, string]);
  const before = (t.match(/\*\*Before you dial:\*\*\s*(.+)/)?.[1] ?? "").replace(/`/g, "").replace(/\s+/g, " ").trim();
  return { opener, then, questions, before };
}

/** Claude's memory files that belong on the Content and Websites pages. TruDrive stays off: it's a favour for a friend, not Travinyx. */
const MEMORY_PAGES = {
  content: ["project_income_content_plan", "feedback_showcase_posts_speak_wider", "feedback_vary_ad_formats", "reference_facebook_groups_leads"],
  websites: [
    "project_travinyx_site_setup",
    "project_six_demos",
    "project_vbm",
    "project_mm_spark",
    "project_riris_bakes",
    "project_bestie_gift",
    "project_argence_cinematic_site",
    "project_jewellery_cinematic",
    "project_watch_cinematic_demo",
    "project_travinyx_scroll_craft_rebuild",
    "project_hosting_vercel_move",
    "feedback_website_standards",
    "feedback_trade_sites_conventional",
    "feedback_demos_distinct_identities",
    "feedback_mockups_always_two_with_real_images",
    "reference_drop_in_motion",
    "reference_local_trade_seo",
    "reference_ui_demo_film",
  ],
};

/**
 * Title and one line for each memory file, from its line in MEMORY.md (kept current, where a file's own description
 * can be weeks old), else the file's description. `rule` for how Claude works, not a site.
 */
function memoryItems(stems: string[]) {
  const indexFile = `${MEMORY_DIR}/MEMORY.md`;
  const index = existsSync(indexFile) ? readFileSync(indexFile, "utf8") : "";
  const out: { title: string; body: string; rule?: boolean }[] = [];
  for (const stem of stems) {
    const f = `${MEMORY_DIR}/${stem}.md`;
    if (!existsSync(f)) continue;
    const raw = readFileSync(f, "utf8");
    // "- [Title](stem.md) — what it says"
    const line = index.match(new RegExp(`^- \\[([^\\]]+)\\]\\(${stem}\\.md\\)\\s*[—–-]\\s*(.+)$`, "m"));
    const title = line?.[1] ?? stem;
    const own = raw.match(/^description:\s*"?(.+?)"?\s*$/m)?.[1] ?? "";
    const desc = (line?.[2] ?? own).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    // No dashes as punctuation on screen: " - " and long dashes become commas.
    const body = clip(desc.replace(/\s+[-–—]\s+/g, ", ").replace(/[–—]/g, ", ").replace(/\s+/g, " ").trim(), 220);
    out.push({ title, body, ...(stem.startsWith("project_") ? {} : { rule: true }) });
  }
  return out;
}

/* ---------- the Brain: Claude's memory files and skills as dots (the app can't read the laptop) ---------- */

const SKILLS_DIR = "C:/Users/ayoda/.claude/skills";

/**
 * Where a memory or skill sits in the Brain. The app finds these by name: "space:Travinyx/Websites" (a space, then its
 * sections), "markets" (Travinyx's markets), "client:Kash", "project:Merseyside", "skills" (Claude's skills) or "claude".
 */
const BRAIN_SPOT: Record<string, string> = {
  travinyx: "space:Travinyx",
  "tx-markets": "markets",
  "tx-content": "space:Travinyx/Content",
  "tx-websites": "space:Travinyx/Websites",
  kash: "client:Kash",
  "cr-jobs": "space:Career",
  merseyside: "project:Merseyside",
  "ps-planner": "space:Personal",
  "ps-sql": "project:SQL speedrun",
  "ps-skills": "space:Personal",
  personal: "space:Personal",
  "tr-gold": "space:Trading/Gold",
  "tr-claudecalls": "space:Trading/Gold/Claude's calls",
  "tr-mycalls": "space:Trading/Gold/My calls",
  "tr-live": "space:Trading/Gold/Live and changes",
  hard75: "space:75 Hard",
  "cl-skills": "skills",
  claude: "claude",
};
/** Each memory file's spot, as the v8/v9 Brain mockups placed them. New files are placed by their name. */
const MEM_SPOT: Record<string, string> = {
  feedback_agencies_first: "cr-jobs", feedback_appointments_buzz_day_before: "ps-planner", feedback_automations_become_skills: "claude",
  feedback_check_whole_site_before_claiming: "travinyx", feedback_cold_email_reply_first: "travinyx", feedback_cvs_use_his_base_layouts: "cr-jobs",
  feedback_db_connections_as_jdbc_url: "ps-sql", feedback_demos_distinct_identities: "tx-websites", feedback_estimate_dont_defer: "tx-markets",
  feedback_everything_to_github: "claude", feedback_gold_work_check_tradingframework: "tr-gold", feedback_he_writes_the_code: "merseyside",
  feedback_learning_projects_not_cramming: "merseyside", feedback_mockups_always_two_with_real_images: "tx-websites",
  feedback_no_em_dashes_no_ai_text: "travinyx", feedback_only_build_what_he_signed_off: "travinyx", feedback_pitch_lead_with_nestor_pain: "kash",
  feedback_planner_edits_that_day_only: "ps-planner", feedback_planner_home_whats_next: "ps-planner", feedback_research_agents_slim: "claude",
  feedback_short_spoken_scripts: "tx-markets", feedback_showcase_posts_speak_wider: "tx-content", feedback_state_cost_before_agent_batches: "claude",
  feedback_trade_sites_conventional: "tx-websites", feedback_vary_ad_formats: "tx-content", feedback_warm_contacts_casual_voice: "travinyx",
  feedback_warm_email_two_paths: "travinyx", feedback_website_standards: "tx-websites",
  project_75_hard: "hard75", project_agency_pipeline: "cr-jobs", project_ai_agents_offer: "kash", project_argence_cinematic_site: "tx-websites",
  project_automation_plan_oct2026: "ps-planner", project_bestie_gift: "tx-websites", project_calc_vault: "personal", project_client_dashboard_skill: "kash",
  project_cloud_agents_portfolio: "cr-jobs", project_david_calls_scorecard: "tr-mycalls", project_desk_setups_cross_market: "tr-gold", project_dropshipping: "personal",
  project_freedom_fibre_interview: "cr-jobs", project_gold_desk_watcher: "tr-gold", project_hosting_vercel_move: "tx-websites", project_income_content_plan: "tx-content",
  project_jewellery_cinematic: "tx-websites", project_job_hours_benefits_constraint: "cr-jobs", project_job_search_2026: "cr-jobs", project_kash_media_drive_folders: "kash",
  project_kash_motors: "kash", project_lead_reignition: "kash", project_lead_research_what_works: "tx-markets", project_made_tech_interview: "cr-jobs", project_mm_spark: "tx-websites",
  project_niche_research_nov2026: "tx-markets", project_onedrive_emptied: "personal", project_personal_scheduler: "ps-planner", project_productivity_audit_oct2026: "personal",
  project_riris_bakes: "tx-websites", project_six_demos: "tx-websites", project_skills_test_dec2026: "cl-skills", project_supabase_watcher: "ps-planner", project_tech24_luke: "travinyx",
  project_the5ers_account_breached: "tr-live", project_trading_desk: "tr-gold", project_travinyx_agent_desk: "tx-markets", project_travinyx_market_stages: "tx-markets",
  project_travinyx_positioning_shift: "travinyx", project_travinyx_scroll_craft_rebuild: "tx-websites", project_travinyx_site_setup: "tx-websites", project_treasury_month_end_ic: "tr-gold",
  project_trudrive_concept: "tx-websites", project_tsmom_broker_test: "tr-gold", project_united_utilities_role: "cr-jobs", project_vbm: "tx-websites", project_watch_cinematic_demo: "tx-websites",
  reference_bash_tool_quirks: "claude", reference_browser_marketplace_scraping: "claude", reference_codex_usage_traps: "claude", reference_drop_in_motion: "tx-websites",
  reference_facebook_groups_leads: "tx-content", reference_fontshare_splittext_traps: "claude", reference_indeed_search_filters: "cr-jobs", reference_kling_mcp: "claude",
  reference_local_trade_seo: "tx-websites", reference_meta_messaging_api: "kash", reference_phone_to_business_enrichment: "tx-markets", reference_pull_tiktok_photos: "claude",
  reference_scrub_jitter_fix: "claude", reference_skill_pack_verdicts: "claude", reference_ui_demo_film: "tx-websites", reference_verifying_scroll_sites: "claude",
  user_application_details: "cr-jobs", user_business_travinyx_pitch: "travinyx", user_kayla_irish_proof: "travinyx", user_sole_trader: "travinyx",
};
const SKILL_SPOT: Record<string, string> = {
  "travinyx-outreach": "tx-markets", "travinyx-site": "tx-websites", "client-mockup": "tx-websites", "client-dashboard": "kash", "post-batch": "tx-content",
  "kash-motors-social-content": "kash", "agency-pipeline": "cr-jobs", "cv-fit": "cr-jobs", "job-list": "cr-jobs", "gold-paper-log": "tr-claudecalls",
  "research-loop": "tr-gold", "replay-blind-reads": "tr-mycalls", "planner-notes": "ps-planner", graphify: "claude", "intake-data": "tr-gold",
  "design-taste-frontend": "tx-websites", teach: "ps-skills", "ad-poster": "tx-content",
};
/** Memories whose words stay on the laptop: the app shows only their title. */
const PRIVATE_MEM = new Set(["user_application_details", "project_job_hours_benefits_constraint"]);

/** One line for the screen: no dashes as punctuation, no email addresses, phone numbers or postcodes. */
function screenLine(s: string, n: number) {
  const t = s
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email hidden]")
    .replace(/\b0\d{2,4} ?\d{3} ?\d{3,4}\b/g, "[number hidden]")
    .replace(/\b[A-Z]{1,2}\d{1,2}[A-Z]? \d[A-Z]{2}\b/g, "[postcode hidden]")
    .replace(/\s+[-–—]\s+/g, ", ")
    .replace(/[–—]/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  return clip(t, n);
}

function brainBoard() {
  if (!existsSync(MEMORY_DIR)) return undefined;
  const indexFile = `${MEMORY_DIR}/MEMORY.md`;
  const index: Record<string, { title: string; hook: string }> = {};
  for (const line of (existsSync(indexFile) ? readFileSync(indexFile, "utf8") : "").split(/\r?\n/)) {
    const m = line.match(/^- \[(.+?)\]\(([^)]+)\.md\)\s*[—–-]+\s*(.+)$/);
    if (m) index[m[2]] = { title: m[1], hook: m[3] };
  }
  const files = readdirSync(MEMORY_DIR).filter((f) => f.endsWith(".md") && f !== "MEMORY.md");
  // [[links]] name a memory by its name, its file name or a short form of either
  const keyOf = new Map<string, string>();
  const raws = new Map<string, string>();
  for (const f of files) {
    const stem = f.slice(0, -3);
    const raw = readFileSync(`${MEMORY_DIR}/${f}`, "utf8").replace(/\r\n/g, "\n");
    raws.set(stem, raw);
    const name = raw.match(/^name:\s*"?(.+?)"?\s*$/m)?.[1] ?? stem;
    const bare = stem.replace(/^(project|feedback|reference|user)_/, "");
    for (const k of [name, stem, stem.replace(/_/g, "-"), bare, bare.replace(/_/g, "-")]) keyOf.set(k.toLowerCase(), stem);
  }
  const resolve = (l: string) => {
    const k = l.toLowerCase().replace(/_/g, "-");
    return keyOf.get(k) ?? keyOf.get(l.toLowerCase()) ?? ["project-", "feedback-", "reference-", "user-"].map((p) => keyOf.get(p + k)).find(Boolean) ?? null;
  };
  const guess = (stem: string) =>
    /(travinyx|kash|demo|site|outreach|lead|pitch)/.test(stem) ? "travinyx" : /(gold|trading|desk)/.test(stem) ? "tr-gold" : /(job|cv|interview)/.test(stem) ? "cr-jobs" : /planner/.test(stem) ? "ps-planner" : "claude";
  const skillNames = existsSync(SKILLS_DIR) ? readdirSync(SKILLS_DIR).filter((d) => SKILL_SPOT[d] && existsSync(`${SKILLS_DIR}/${d}/SKILL.md`)) : [];
  const memories = files.map((f) => {
    const stem = f.slice(0, -3);
    const raw = raws.get(stem)!;
    const head = raw.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    const desc = head.match(/^description:\s*"?(.+?)"?\s*$/m)?.[1] ?? "";
    const ix = index[stem];
    const links = [...new Set([...raw.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1].trim()))]
      .map((l) => (resolve(l) ? `m:${resolve(l)}` : skillNames.includes(l) ? `sk:${l}` : null))
      .filter((l): l is string => !!l && l !== `m:${stem}`);
    return {
      id: stem,
      title: screenLine(ix?.title ?? stem.replace(/^(project|feedback|reference|user)_/, "").replace(/_/g, " "), 80),
      // MEMORY.md's line is kept current; a file's own description can be weeks old
      body: PRIVATE_MEM.has(stem) ? "Kept in Claude's memory on the laptop." : screenLine(ix?.hook || desc, 320),
      type: head.match(/^\s*type:\s*(\w+)/m)?.[1] ?? stem.split("_")[0],
      when: head.match(/modified:\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null,
      home: BRAIN_SPOT[MEM_SPOT[stem] ?? guess(stem)] ?? "claude",
      links,
    };
  });
  const skills = skillNames.map((d) => {
    const raw = readFileSync(`${SKILLS_DIR}/${d}/SKILL.md`, "utf8");
    return { id: d, body: screenLine(raw.match(/^description:\s*"?(.+?)"?\s*$/m)?.[1] ?? "", 220), home: BRAIN_SPOT[SKILL_SPOT[d]] ?? "claude" };
  });
  // When Claude's memory last changed, so a sync with nothing new leaves this part of the board as it was.
  const newest = Math.max(0, ...files.map((f) => statSync(`${MEMORY_DIR}/${f}`).mtimeMs), ...skillNames.map((d) => statSync(`${SKILLS_DIR}/${d}/SKILL.md`).mtimeMs));
  return { built_at: new Date(newest || Date.now()).toISOString(), memories, skills };
}

function txBoard(contactLog: Csv) {
  const mk = txMarkets();
  const scripts: Record<string, ReturnType<typeof readScript>> = {};
  for (const m of mk.filter((x) => x.group === "calls")) scripts[m.id] = readScript(`${VALIDATION}/${m.id.toUpperCase()}-questions.md`);
  return {
    built_at: new Date().toISOString(),
    contacts: contacts(contactLog),
    markets: mk,
    scripts,
    content: memoryItems(MEMORY_PAGES.content),
    websites: memoryItems(MEMORY_PAGES.websites),
  };
}

/* ---------- run ---------- */

async function main() {
  if (args[0] === "check-csv") {
    // Parse and re-write each CSV in memory: they must come back byte for byte, or writing them would change them.
    for (const f of [LEADS, AGENCIES, CONTACT_LOG]) {
      const raw = readFileSync(f, "utf8");
      const csv = parseCsv(raw);
      const back = (csv.bom ? "\uFEFF" : "") + [csv.header, ...csv.rows.map((r) => csv.header.map((h) => r[h] ?? ""))].map((r) => r.map(cell).join(",")).join(csv.eol) + csv.eol;
      console.log(f.split("/").pop(), csv.rows.length, "rows", back === raw ? "same" : "DIFFERENT");
    }
    return;
  }
  if (args[0] !== "sync") {
    console.log("Usage: npx -y tsx C:/dev/planner/scripts/sales.mts sync [--dry]");
    process.exit(1);
  }
  const leads = readCsv(LEADS);
  const agencies = readCsv(AGENCIES);
  const contactLog = readCsv(CONTACT_LOG);
  const dump = args.indexOf("--dump");

  // --dump only writes a file for testing, so it never touches the API.
  if (dump < 0) await down(leads, agencies, contactLog);

  const rows = leadRows(leads, agencies);
  const board = { at: today, followups: followups(leads, agencies, contactLog), waiting: waiting(leads), markets: markets(), agents: agents(leads, agencies), tx: txBoard(contactLog), brain: brainBoard() };
  const stages = rows.reduce<Record<string, number>>((m, r) => ((m[r.stage] = (m[r.stage] ?? 0) + 1), m), {});
  console.log(`Up: ${rows.length} leads (first-time stages ${JSON.stringify(stages)}), ${board.followups.length} follow-ups, ${board.waiting.length} waiting, ${board.markets.length} markets, ${board.agents.length} agents`);
  const t = board.tx;
  console.log(`Travinyx: ${t.markets.length} markets (${t.markets.filter((m) => m.group === "calls").length} at calls), ${t.contacts.emails} emails and ${t.contacts.calls} calls in contact-log.csv, scripts for ${Object.keys(t.scripts).filter((k) => t.scripts[k]).join(", ") || "none"}, ${t.content.length} content and ${t.websites.length} website notes, board ${(JSON.stringify(board).length / 1024).toFixed(1)} KB`);
  if (!t.markets.length) console.log(`  No ${MARKETS_FILE}: the dashboard shows the markets once it exists.`);
  const br = board.brain;
  console.log(br ? `Brain: ${br.memories.length} memories and ${br.skills.length} skills, ${(JSON.stringify(br).length / 1024).toFixed(1)} KB` : `Brain: no memory folder at ${MEMORY_DIR}`);
  if (dump >= 0) {
    // What the app's GET /sales would return on a first pull, for testing the page without the API.
    const leadsOut = rows.map((r) => ({ id: r.id, stage: r.stage, tps: null, tps_at: null, data: r.data }));
    writeFileSync(args[dump + 1], JSON.stringify({ at: new Date().toISOString(), leads: leadsOut, board, log: [] }));
    console.log(`Wrote ${args[dump + 1]}`);
    return;
  }
  if (dry) {
    console.log(JSON.stringify({ waiting: board.waiting, followups: board.followups }, null, 2));
    return;
  }
  const r = await svc<{ changed: number }>("sales-push", { leads: rows, board });
  console.log(`Pushed: ${r.changed} row(s) changed`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
