// Travinyx sales, from the laptop: feeds the planner's Sales page and brings what David logs there back into the CSVs.
//
//   npx -y tsx C:/dev/planner/scripts/sales.mts sync         bring calls and TPS checks down, then push leads and the board up
//   npx -y tsx C:/dev/planner/scripts/sales.mts sync --dry   show what would change, write and send nothing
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

function leadRows(leads: Csv, agencies: Csv) {
  const out: { id: string; stage: string; data: Record<string, unknown> }[] = [];
  for (const r of leads.rows) {
    if (!r.id) continue;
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
  const out: { lead_id: string; name: string; what: string; due: string; since: string }[] = [];
  for (const r of agencies.rows) {
    if (!/sent|drafted/i.test(r.status) || !r.next_date) continue;
    const what = /drafted/i.test(r.status) ? `Send touch 1. ${cap(r.next_action)}` : `${cap(r.next_action.replace(/^touch 2/i, "touch 2 email"))}. First emailed ${lastContact.has(r.id) ? shortDate(Date.parse(lastContact.get(r.id)!)) : "earlier"}`;
    out.push({ lead_id: r.id, name: r.name, what: clip(what, 140), due: r.next_date, since: lastContact.get(r.id) ?? r.next_date });
  }
  for (const r of leads.rows) {
    if (!r.next_date || !r.status || /letting/i.test(r.group) || /not a fit|skipped/i.test(r.status)) continue;
    out.push({ lead_id: r.id, name: r.name, what: clip(cap(r.next_action), 140), due: r.next_date, since: lastContact.get(r.id) ?? r.next_date });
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

  await down(leads, agencies, contactLog);

  const rows = leadRows(leads, agencies);
  const board = { at: today, followups: followups(leads, agencies, contactLog), waiting: waiting(leads), markets: markets(), agents: agents(leads, agencies) };
  const stages = rows.reduce<Record<string, number>>((m, r) => ((m[r.stage] = (m[r.stage] ?? 0) + 1), m), {});
  console.log(`Up: ${rows.length} leads (first-time stages ${JSON.stringify(stages)}), ${board.followups.length} follow-ups, ${board.waiting.length} waiting, ${board.markets.length} markets, ${board.agents.length} agents`);
  const dump = args.indexOf("--dump");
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
