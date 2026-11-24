// Puts the gold trading record into the planner's Trading space, as notes under Gold:
//   Claude's calls    the daily paper log (day by day and week by week), the free-trading weeks, the blind reads
//   My calls          the live calls in chat and each replay session, with your reasons in your own words
//   Live and changes  the funded account, the demo bot going live, strategies added and switched off,
//                     the weekly research loop, and the demo bot's record so far
// It reads the review pack that TradingFramework's review_export.py makes (every gold call and trade in one place).
//
//   npx -y tsx C:/dev/planner/scripts/import-trading.mts            dry run: says what it would add
//   npx -y tsx C:/dev/planner/scripts/import-trading.mts --apply    write the notes
//   --pack <folder>   a newer pack (default: the newest folder in TradingFramework/var/results/review_export)
//
// Safe to run again after a new pack: each note has a fixed id, so it's updated, never doubled. Notes you
// deleted in the app stay deleted, and a write-up added to a note is kept.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { NoteType } from "../src/lib/notesCore";
import type { List } from "../src/lib/types";

const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
const apply = args.includes("--apply");

const EXPORTS = "C:/dev/TradingFramework/var/results/review_export";
const pack = flag("pack") ?? join(EXPORTS, readdirSync(EXPORTS).filter((d) => /^\d{8}$/.test(d)).sort().pop()!);
if (!existsSync(join(pack, "ALL_TRADES.csv"))) throw new Error(`No review pack in ${pack}. Make one with review_export.py first.`);

// ---------- reading the pack ----------

type Row = Record<string, string>;

/** A CSV file as rows (quoted fields, commas and newlines inside quotes). */
function csv(file: string): Row[] {
  const text = readFileSync(join(pack, file), "utf8").replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((x) => x !== ""));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const num = (s: string | undefined) => (s === undefined || s === "" ? null : Number(s));
const r2 = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}R`;
const price = (s: string) => (s ? String(Math.round(Number(s) * 100) / 100) : "?");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const UK = "Europe/London";
const ukDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: UK }); // 2026-10-14
const ukDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: UK, weekday: "short", day: "numeric", month: "short" });
/** A UK wall-clock time ("2026-10-12 02:08:51") as an ISO time. */
function fromUk(local: string): string {
  const [d, t = "12:00:00"] = local.trim().split(/[ T]/);
  const guess = new Date(`${d}T${t}Z`);
  const shown = new Date(guess.toLocaleString("en-US", { timeZone: UK }));
  const back = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (shown.getTime() - back.getTime())).toISOString();
}
const plus = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

// ---------- the notes ----------

interface Draft {
  key: string;
  section: "claude" | "mine" | "live";
  author: string;
  kind: NoteType;
  title?: string;
  body: string;
  at: string;
}
const drafts: Draft[] = [];
const add = (d: Draft) => drafts.push(d);
const DESK = "Trading desk";

const STATUS: Record<string, (r: number | null) => string> = {
  won: (r) => `won, ${r2(r ?? 0)}`,
  lost: (r) => `lost, ${r2(r ?? 0)}`,
  timed_out: (r) => `ran out of time, ${r2(r ?? 0)}`,
  missed: () => "missed (price went without it)",
  expired: () => "never triggered",
  cancelled: () => "cancelled",
  invalidated: () => "called off (the setup broke first)",
};
const outcome = (status: string, r: string) => (STATUS[status] ?? (() => status || "open"))(num(r));
const filled = (s: string) => s === "won" || s === "lost" || s === "timed_out";

/* Claude's daily paper log: one note a day, one a week. */
const paper = csv("by_source/paper_log_setups.csv");
const logDir = join(pack, "raw/paper_log");
const days = readdirSync(logDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).map((f) => f.slice(0, 10)).sort();
for (const day of days) {
  const text = readFileSync(join(logDir, `${day}.md`), "utf8");
  const bias = text.match(/^Bias:\s*(.+)$/m)?.[1].trim().replace(/\.+$/, "");
  const why = text.match(/^Why:\s*(.+)$/m)?.[1].trim();
  const setups = paper.filter((s) => ukDay(s.created_utc) === day);
  const lines = setups.map((s) => `- ${s.name} (${s.side} ${price(s.entry)}, stop ${price(s.stop)}, target ${price(s.target)}): ${outcome(s.status, s.r)}`);
  const done = setups.filter((s) => filled(s.status));
  const total = done.reduce((t, s) => t + (num(s.r) ?? 0), 0);
  const won = done.filter((s) => s.status === "won").length;
  if (!setups.length && !bias && !why) continue;
  const at = setups.length ? setups.map((s) => s.created_utc).sort()[0] : fromUk(`${day} 07:00:00`);
  add({
    key: `paper-day:${day}`,
    section: "claude",
    author: "claude",
    kind: "agent",
    at,
    body: [
      `Gold, ${ukDate(at)}.${bias ? ` Bias: ${bias}.` : ""}`,
      why ? `Why: ${why}` : null,
      "",
      setups.length ? `${plural(setups.length, "setup")}:` : "No new setups.",
      ...lines,
      setups.length ? "" : null,
      setups.length ? `Filled on their written condition: ${done.length}${done.length ? ` (${won} won, ${done.length - won} lost or out of time), ${r2(total)}` : ""}.` : null,
    ]
      .filter((x) => x !== null)
      .join("\n")
      .trim(),
  });
}
const weeks = [...new Set(days.map((d) => mondayOf(d)))];
function mondayOf(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + (d.getUTCDay() === 0 ? 7 : 0));
  return d.toISOString().slice(0, 10);
}
for (const monday of weeks) {
  const end = new Date(`${monday}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 5);
  const inWeek = paper.filter((s) => mondayOf(ukDay(s.created_utc)) === monday);
  if (!inWeek.length) continue;
  const cond = inWeek.filter((s) => filled(s.status));
  const touch = inWeek.filter((s) => filled(s.touch_status));
  const sum = (xs: Row[], f: string) => xs.reduce((t, s) => t + (num(s[f]) ?? 0), 0);
  const at = fromUk(`${end.toISOString().slice(0, 10)} 12:00:00`);
  add({
    key: `paper-week:${monday}`,
    section: "claude",
    author: "claude",
    kind: "evidence",
    at,
    body: [
      `Paper log, week of ${ukDate(`${monday}T12:00:00Z`)}: ${plural(inWeek.length, "setup")} logged.`,
      `Waiting for the written condition: ${cond.length} filled, ${cond.filter((s) => s.status === "won").length} won, ${r2(sum(cond, "r"))}.`,
      `The same setups on a plain touch: ${touch.length} filled, ${touch.filter((s) => s.touch_status === "won").length} won, ${r2(sum(touch, "touch_r"))}.`,
    ].join("\n"),
  });
}

/* Claude free-trading three of your replay weeks. */
const free = csv("by_source/claude_free_weeks_orders.csv");
const runs = [...new Set(free.map((o) => o.run))];
runs.forEach((run, i) => {
  const orders = free.filter((o) => o.run === run);
  const closed = orders.filter((o) => o.state === "closed" && o.r !== "");
  const total = closed.reduce((t, o) => t + (num(o.r) ?? 0), 0);
  const week = orders[0].week;
  add({
    key: `free-week:${run}`,
    section: "claude",
    author: "claude",
    kind: "agent",
    at: plus("2026-11-12T12:00:00Z", i),
    body: [
      `Claude traded a whole replay week on its own (Monday ${week}, the date hidden from it), same week as one of yours.`,
      `${plural(orders.length, "order")}, ${closed.length} filled and closed: ${closed.filter((o) => (num(o.r) ?? 0) > 0).length} in profit, ${r2(total)}.`,
      "",
      ...closed.map((o) => `- ${o.fill_label} ${o.side} ${o.type} ${price(o.entry)}, stop ${price(o.sl0)}, target ${price(o.tp)}: ${o.exit_why}, ${r2(num(o.r) ?? 0)}. Why: ${o.why}`),
      orders.length > closed.length ? `- ${plural(orders.length - closed.length, "order")} never filled or got cancelled.` : null,
    ]
      .filter((x) => x !== null)
      .join("\n"),
  });
});

/* Your replay sessions, and Claude's blind read of each moment. */
const replay = csv("by_source/replay_calls_skips_plans_drills.csv");
const blind = new Map(csv("by_source/replay_blind_claude_reads.csv").map((b) => [b._file.replace(/\.json$/, ""), b]));
const sessionDir = join(pack, "raw/replay_sessions");
const sessions = [...new Set(replay.map((r) => r.session_id).filter(Boolean))].sort();
for (const id of sessions) {
  const file = join(sessionDir, `${id}.json`);
  const meta = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { created_utc?: string; monday?: string }) : {};
  const at = meta.created_utc ?? fromUk(`${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)} ${id.slice(9, 11)}:${id.slice(11, 13)}:00`);
  const rows = replay.filter((r) => r.session_id === id);
  const calls = rows.filter((r) => r.kind === "call");
  if (!calls.length) continue;
  const graded = calls.filter((c) => c.r !== "");
  const total = graded.reduce((t, c) => t + (num(c.r) ?? 0), 0);
  const random = calls.reduce((t, c) => t + (num(c.random_r) ?? 0), 0);
  const count = (s: string) => calls.filter((c) => c.status === s).length;
  const others = (["plan", "drill", "bias_pre"] as const).map((k) => [k, rows.filter((r) => r.kind === k).length] as const).filter(([, n]) => n);
  const year = calls[0].week_year;
  add({
    key: `replay:${id}`,
    section: "mine",
    author: DESK,
    kind: "session",
    at,
    body: [
      `Replay session: a ${year} week${meta.monday ? ` (Monday ${meta.monday})` : ""}, the date hidden while you played.`,
      `${plural(calls.length, "call")}: ${count("won")} won, ${count("lost")} lost, ${count("timed_out")} ran out of time${count("missed") ? `, ${count("missed")} missed` : ""}. ${r2(total)}.`,
      `Random trades at the same moments: ${r2(random)}.`,
      others.length ? `Also: ${others.map(([k, n]) => plural(n, { plan: "plan", drill: "level drill", bias_pre: "bias call" }[k])).join(", ")}.` : null,
      "",
      ...calls.map((c) => {
        const res = c.r !== "" ? outcome(c.status, c.r) : outcome(c.status === "expired" ? "expired" : c.status, "");
        // Your words as you typed them. Line breaks become " / " so each call stays on one line.
        const why = c.reason.trim().replace(/\s*\n+\s*/g, " / ");
        return `- ${c.at} ${c.side} ${c.entry_type}: ${res}.${why ? ` Your reason: "${why}"` : ""}`;
      }),
    ]
      .filter((x) => x !== null)
      .join("\n"),
  });

  const reads = calls.map((c) => ({ c, b: blind.get(c.id) })).filter((x) => x.b);
  if (!reads.length) continue;
  const traded = reads.filter((x) => x.b!.side !== "no trade");
  const filledReads = reads.filter((x) => x.c.claude_r !== "");
  const claudeTotal = filledReads.reduce((t, x) => t + (num(x.c.claude_r) ?? 0), 0);
  add({
    key: `blind:${id}`,
    section: "claude",
    author: "claude",
    kind: "agent",
    at: plus(at, 1),
    body: [
      `Claude's blind reads on your replay session of ${ukDate(at)} (a ${year} week). It saw only the bars up to each of your moments: no date, and not your call.`,
      `${plural(reads.length, "moment")}: it placed ${plural(traded.length, "order")} and stayed out of ${reads.length - traded.length}. ${filledReads.length} filled, ${r2(claudeTotal)}.`,
      "",
      ...reads.map(({ c, b }) => {
        const mine = `you: ${c.side}, ${c.r !== "" ? r2(num(c.r) ?? 0) : c.status}`;
        if (b!.side === "no trade") return `- ${c.at}: Claude stayed out (${mine}).`;
        const res = c.claude_r !== "" ? r2(num(c.claude_r) ?? 0) : "not filled";
        const first = b!.reason.split(/(?<=\.)\s/)[0];
        return `- ${c.at}: Claude ${b!.side} ${b!.entry_type} ${price(b!.entry)}, stop ${price(b!.stop)}, target ${price(b!.target)}: ${res} (${mine}). ${first}`;
      }),
    ].join("\n"),
  });
}

/* Live calls in chat (7 and 14 Oct). */
const live = csv("by_source/live_calls_7oct_14oct.csv").filter((x) => x.source === "live_chat_calls");
for (const date of [...new Set(live.map((x) => x.week_or_date))]) {
  const calls = live.filter((x) => x.week_or_date === date);
  const right = calls.filter((x) => x.outcome.startsWith("read right")).length;
  const traded = calls.filter((x) => x.outcome.includes("traded=True"));
  const tradedWrong = traded.filter((x) => x.outcome.startsWith("read wrong")).length;
  const first = calls.map((x) => x.when).sort()[0];
  add({
    key: `live-calls:${date}`,
    section: "mine",
    author: DESK,
    kind: "session",
    at: fromUk(`${date} ${first}:00`),
    body: [
      `Live calls in chat, ${ukDate(fromUk(`${date} 12:00:00`))}: ${plural(calls.length, "read")}, ${right} right.${
        traded.length ? ` You traded ${traded.length} of them on the funded account${tradedWrong === traded.length ? `, and ${traded.length === 1 ? "it was a wrong read" : `${traded.length === 2 ? "both" : "all"} were wrong reads`}` : ""}.` : ""
      }`,
      "",
      ...calls.map((x) => {
        const [call, result] = x.reason.split(" | ");
        const verdict = x.outcome.replace("traded=True", "traded").replace("traded=False", "not traded").replace(", ", ", ");
        return `- ${x.when} "${call.trim()}": ${verdict}. ${result ?? ""}`.trim();
      }),
    ].join("\n"),
  });
}

/* What the replay calls show, and the totals so far. */
add({
  key: "mine:findings-20261114",
  section: "mine",
  author: DESK,
  kind: "evidence",
  at: "2026-11-14T12:00:00.000Z",
  body: [
    "What your 46 replay calls show (round 1, 2019 to 2023 weeks):",
    "- Win rate 41.3% against a breakeven of 42.2% at your 1.37 payoff. No margin yet, but nothing broken.",
    "- 12:00 to 14:30 UK: your 8 calls lost -8.60R. Everything else made +7.8R. Gold itself does badly in that window.",
    "- No M15 bias: -6.54R over 20 calls. With a bias: +5.72R over 26.",
    "- 44 of 46 entries were \"now\". Inside a zone +0.08R a trade, outside -0.56R.",
    "- Stops under 0.6x the M15 ATR: -2.96R over 4. Stops of 0.6 to 1.0 ATR: +0.195R a trade, 54% won.",
    "- Evening and late NY were your best hours (10 of 13 won). London was your worst (1 of 9).",
    "- 46 calls can only show effects of about 0.3R. A +0.10R edge needs about 440 trades.",
    "Round 2 uses weeks from Oct 2025 on, because old gold moved about a third as much as gold does now.",
  ].join("\n"),
});

const summary = new Map(csv("SUMMARY.csv").map((s) => [`${s.source}|${s.actor}`, s]));
const line = (label: string, key: string, noun = "trade") => {
  const s = summary.get(key);
  return s ? `- ${label}: ${plural(Number(s.n), noun)}, ${Math.round(Number(s.win_rate) * 100)}% won, ${r2(Number(s.total_R))}` : null;
};
const packAt = fromUk(`${pack.slice(-8, -4)}-${pack.slice(-4, -2)}-${pack.slice(-2)} 22:54:00`);
add({
  key: "claude:summary",
  section: "claude",
  author: "claude",
  kind: "evidence",
  at: packAt,
  body: [
    `Claude's gold calls so far, up to ${ukDate(packAt)}:`,
    line("Blind reads on your replay moments", "replay|claude_blind"),
    line("Free-trading 3 of your replay weeks", "claude_free_week|claude_free"),
    line("Daily paper log, waiting for its written condition", "paper_log|claude_paper_with_condition"),
    line("The same setups filled on first touch", "paper_log|claude_paper_blind_touch"),
    "- The judge (Claude saying yes or no to each paper setup before it fills): yes to 14, 57% won, +8.53R. No to 69, 38% won, -4.50R.",
    "None of these has enough trades to show an edge yet.",
  ]
    .filter((x) => x !== null)
    .join("\n"),
});
add({
  key: "mine:summary",
  section: "mine",
  author: DESK,
  kind: "evidence",
  at: plus(packAt, 1),
  body: [
    `Your gold calls so far, up to ${ukDate(packAt)}:`,
    line("Replay round 1 (2019 to 2023 weeks)", "replay|david", "call"),
    line("Random trades at the same moments, for comparison", "replay|random"),
    "- Live calls in chat (7 and 14 Oct): 7 reads, 4 right. No live calls logged since.",
    "- Replay round 2 (weeks from Oct 2025 on, gold as it moves now): no calls yet.",
  ]
    .filter((x) => x !== null)
    .join("\n"),
});

/* Live and changes: the funded account, the demo bot and what changed on it, the research loop. */
add({
  key: "live:the5ers-20261007",
  section: "live",
  author: DESK,
  kind: "evidence",
  at: "2026-10-07T17:30:00.000Z",
  body: [
    "The5ers $5K funded account (High Stakes) breached on Wed 7 Oct: 3 trades at 0.25 lots, -$268.93, each one against the written plan. The account was disabled.",
    "Since then everything is practice, paper or demo. No real money.",
  ].join("\n"),
});

const bot = csv("by_source/demo_bot_events.csv");
const NAMES: Record<string, string> = {
  paper_log: "Claude's paper log setups",
  ai_plan: "the AI notes' plans",
  david_call: "your own calls from the desk",
  zone_rotation: "zone rotation",
  zone_tight: "zone tight",
  zone_breakout: "zone breakout",
  htf_breakout: "HTF breakout",
  tsy_month_end: "Treasury month end",
  choch: "CHoCH",
  vwap: "VWAP",
};
const nice = (k: string) => NAMES[k] ?? k;
let before: string[] = [];
for (const e of bot.filter((x) => x.event === "started")) {
  const now = Object.keys(JSON.parse(e.magic || "{}") as Record<string, number>);
  if (!before.length) {
    add({
      key: "live:bot-start",
      section: "live",
      author: DESK,
      kind: "decision",
      title: "Demo bot live on the IC Markets demo",
      at: fromUk(e.at),
      body: `Started ${ukDate(fromUk(e.at))} ${e.at.slice(11, 16)} with ${now.length} strategies: ${now.map(nice).join(", ")}. It fires the desk watcher's setups on a demo account. No real money.`,
    });
  } else {
    for (const k of now.filter((x) => !before.includes(x))) {
      add({
        key: `live:bot-add:${k}`,
        section: "live",
        author: DESK,
        kind: "decision",
        title: `Added to the demo bot: ${nice(k)}`,
        at: fromUk(e.at),
        body: `From ${ukDate(fromUk(e.at))} ${e.at.slice(11, 16)} the demo bot also places ${nice(k)}.${k === "ai_plan" ? " It never got to trade one (0 trades)." : ""}`,
      });
    }
  }
  before = now;
}
const offSeen = new Set<string>();
for (const e of bot.filter((x) => x.event === "skipped" && x.why === "strategy switched off")) {
  if (offSeen.has(e.strategy)) continue;
  offSeen.add(e.strategy);
  const rec = summary.get(`demo_bot|bot:${e.strategy}`);
  add({
    key: `live:bot-off:${e.strategy}`,
    section: "live",
    author: DESK,
    kind: "decision",
    title: `Switched off: ${nice(e.strategy)}`,
    at: fromUk(e.at),
    body: `The demo bot skipped ${nice(e.strategy)} as switched off from ${ukDate(fromUk(e.at))} ${e.at.slice(11, 16)}.${
      rec ? ` Its record on the demo: ${plural(Number(rec.n), "trade")}, ${Math.round(Number(rec.win_rate) * 100)}% won, ${r2(Number(rec.total_R))}.` : ""
    }`,
  });
}

const ideas = csv("by_source/research_loop_ideas.csv").filter((x) => x.event === "tested");
for (const week of [...new Set(ideas.map((x) => x.week))]) {
  const tested = ideas.filter((x) => x.week === week);
  const passed = tested.filter((x) => x.passed === "True");
  // Saturday 12:00 of that ISO week, when the loop runs.
  const [y, w] = week.split("-W").map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const sat = new Date(jan4.getTime() + ((w - 1) * 7 - ((jan4.getUTCDay() + 6) % 7) + 5) * 86_400_000);
  const firstGate = (x: Row) => {
    try {
      return ((JSON.parse(x.failed_gates || "[]") as string[])[0] ?? "").split(" (")[0];
    } catch {
      return x.failed_gates;
    }
  };
  add({
    key: `live:research:${week}`,
    section: "live",
    author: DESK,
    kind: "evidence",
    at: fromUk(`${sat.toISOString().slice(0, 10)} 12:00:00`),
    body: [
      `Research loop, ${ukDate(sat.toISOString())}: ${plural(tested.length, "idea")} tested on 2019 to 2026, ${passed.length} passed. A pass would go to the demo account by itself.`,
      "",
      ...tested.map((x) => `- ${x.name}: ${x.trades || 0} trades, ${x.avg_R ? r2(Number(x.avg_R)) : "?"} a trade. ${x.passed === "True" ? "Passed." : `Failed: ${firstGate(x)}.`}`),
    ].join("\n"),
  });
}

const strategies = [...summary.values()].filter((s) => s.source === "demo_bot" && s.actor.startsWith("bot:")).sort((a, b) => Number(b.total_R) - Number(a.total_R));
const all = summary.get("demo_bot|bot (all strategies)");
const lastAt = bot.map((x) => x.at).sort().pop()!;
add({
  key: "live:bot-record",
  section: "live",
  author: DESK,
  kind: "evidence",
  at: fromUk(lastAt),
  body: [
    `The demo bot's record, ${ukDate(fromUk(bot[0].at))} to ${ukDate(fromUk(lastAt))}${all ? `: ${plural(Number(all.n), "trade")}, ${Math.round(Number(all.win_rate) * 100)}% won, ${r2(Number(all.total_R))}` : ""}.`,
    "",
    ...strategies.map((s) => `- ${nice(s.actor.slice(4))}: ${plural(Number(s.n), "trade")}, ${Math.round(Number(s.win_rate) * 100)}% won, ${r2(Number(s.total_R))}`),
    "",
    "Demo only. Most strategies were switched off part way, so the counts are uneven.",
  ].join("\n"),
});

// ---------- where they go ----------

const { data: state, error: e1 } = await db.from("app_state").select("user_id, lists:data->lists").limit(1).single();
if (e1) throw e1;
const lists = (state.lists ?? []) as List[];
const trading = lists.find((l) => l.name === "Trading");
if (!trading) throw new Error("No Trading space in the planner.");
const sec = (name: string) => {
  const s = trading.sections?.find((x) => x.name === name);
  if (!s) throw new Error(`Trading has no "${name}" section. Run scripts/set-space-sections.sql first.`);
  return s.id;
};
const SECTION = { claude: sec("Claude's calls"), mine: sec("My calls"), live: sec("Live and changes") };

/** The same key always makes the same id, so running this again updates notes instead of doubling them. */
const idFor = (key: string) => {
  const h = createHash("sha1").update(`planner-trading:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const rows = drafts.map((d) => ({
  id: idFor(d.key),
  user_id: state.user_id,
  space_id: trading.id,
  section_id: SECTION[d.section],
  project_id: null,
  part_id: null,
  task_id: null,
  author: d.author,
  kind: d.kind,
  title: d.title ?? null,
  body: d.body,
  feeling: null,
  day: null,
  images: [],
  created_at: d.at,
}));

const { data: existing, error: e2 } = await db.from("notes").select("id, body, title, section_id, created_at, kind").in("id", rows.map((r) => r.id));
if (e2) throw e2;
const have = new Map((existing ?? []).map((n: { id: string }) => [n.id, n]));
const same = (a: Record<string, unknown>, b: (typeof rows)[number]) =>
  a.body === b.body && a.title === b.title && a.section_id === b.section_id && a.kind === b.kind && new Date(a.created_at as string).getTime() === new Date(b.created_at).getTime();
const changed = rows.filter((r) => !have.has(r.id) || !same(have.get(r.id) as Record<string, unknown>, r));

const per = (k: Draft["section"]) => drafts.filter((d) => d.section === k).length;
console.log(`Pack: ${pack}`);
console.log(`Notes: ${drafts.length} (Claude's calls ${per("claude")}, My calls ${per("mine")}, Live and changes ${per("live")}). New or changed: ${changed.length}.`);
if (args.includes("--show")) for (const d of drafts) console.log(`\n[${d.section}] ${d.at} ${d.kind}${d.title ? ` "${d.title}"` : ""}\n${d.body}`);
// --dump <file>: the notes as the app keeps them, to load into a local preview. Nothing is written to the planner.
if (flag("dump")) {
  const { writeFileSync } = await import("node:fs");
  const asNotes = rows.map(({ user_id: _u, ...r }) => ({ ...r, tidy: null, updated_at: r.created_at, deleted_at: null }));
  writeFileSync(flag("dump")!, JSON.stringify({ notes: asNotes, sections: trading.sections, listId: trading.id }));
  console.log(`Dumped ${asNotes.length} notes to ${flag("dump")}.`);
  process.exit(0);
}
if (!apply) {
  console.log("Dry run. Add --apply to write them (--show prints every note).");
  process.exit(0);
}
// Upsert only the columns this import owns, so a deleted note stays deleted and a write-up stays.
for (let i = 0; i < changed.length; i += 100) {
  const { error } = await db.from("notes").upsert(changed.slice(i, i + 100), { onConflict: "id" });
  if (error) throw error;
}
console.log(`Wrote ${changed.length} notes into Trading > Gold.`);
