"use client";

import { useMemo, useRef, useState } from "react";
import { useAppState } from "@/lib/store";
import { todayYmd } from "@/lib/dates";
import { projectTasks, nextUp, sortProjects } from "@/lib/projects";
import { useSales } from "@/lib/sales";
import { spacePlace } from "@/lib/spaces";
import { tpsState, type Lead, type TxMarket } from "@/lib/salesCore";
import {
  CALL_STAGES,
  CALL_TARGET,
  MARKET_GROUPS,
  STAGE_NAME,
  beforeDial,
  dayOf,
  goodUntil,
  lateFollowups,
  lowConfidence,
  marketFirms,
  marketRows,
  nextSteps,
  numbers,
  sheetFor,
  shortDay,
  townOf,
  warningLines,
  warningsOf,
  type CallStage,
  type Firm,
  type FirmState,
  type MarketRow,
  type Warnings,
} from "@/lib/travinyx";
import { useFitCount, useFitsWhole, useWide } from "./fit";
import { Icon } from "./Icon";
import { SyncLine, type Place } from "./Sidebar";
import { useNow, useUI } from "./ui";

/**
 * Travinyx as its own dashboard (v9, approved 9 Dec 2026): opening it swaps the sidebar for its own menu, and every
 * level opens inside it: Overview, Markets > a market > a firm, Ready to call, Clients, Content, Websites.
 * The data is the sales data the laptop pushes (scripts/sales.mts) plus the calls logged here.
 */

export type TxPlace = `tx:${string}`;
export const isTx = (p: string): p is TxPlace => p.startsWith("tx:");

const s = (n: number, one: string, many: string) => (n === 1 ? one : many);
const card = "rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5 md:px-5 md:py-4";

/** Travinyx's colour: its space's dot in the sidebar. */
function useTxColor() {
  const state = useAppState();
  return state.lists.find((l) => l.name.toLowerCase() === "travinyx")?.color ?? "#2f5bd8";
}

/** Firms ready to call now, for the sidebar's number. */
export function useReadyCount(): number {
  const { leads, log } = useSales();
  const today = todayYmd(new Date(useNow()));
  return useMemo(() => marketFirms(leads, log, today).filter((f) => f.state === "ready").length, [leads, log, today]);
}

/** Everything the dashboard and the Home card show, worked out once per change. */
function useTx(live = false) {
  const sales = useSales({ live });
  const state = useAppState();
  const today = todayYmd(new Date(useNow()));
  const { leads, log, board } = sales;
  const clients = state.clients;
  const tx = useMemo(() => {
    const firms = marketFirms(leads, log, today);
    const markets = board?.tx?.markets ?? [];
    const rows = marketRows(markets, firms);
    const n = numbers(board, leads, log, today);
    const late = lateFollowups(board, leads, log, today);
    return {
      today,
      firms,
      markets,
      rows,
      n,
      late,
      steps: nextSteps({ rows, late, talking: n.talking, log, today }),
      ready: firms.filter((f) => f.state === "ready"),
      warnings: warningsOf(firms),
      clients: (clients ?? []).filter((c) => c.stage === "client"),
      synced: board?.tx?.built_at ? dayOf(board.tx.built_at) : (board?.at ?? null),
      empty: leads.length === 0 && !board,
    };
  }, [leads, log, board, clients, today]);
  return { ...tx, sales };
}
type Tx = ReturnType<typeof useTx>;

/* ---------- the sidebar: Travinyx's own menu ---------- */

export function TravinyxNav({ current, onPick }: { current: TxPlace; onPick: (p: Place) => void }) {
  const state = useAppState();
  const ready = useReadyCount();
  const color = useTxColor();
  const space = state.lists.find((l) => l.name.toLowerCase() === "travinyx");
  const top = current.slice(3).split("/")[0] || "overview";
  const item = (go: string, label: string, icon: Parameters<typeof Icon>[0]["name"], right?: React.ReactNode) => (
    <button onClick={() => onPick(`tx:${go}`)} aria-current={top === go ? "page" : undefined}>
      <Icon name={icon} size={16} />
      {label}
      {right}
    </button>
  );
  return (
    <nav className="thin-scroll flex h-full flex-col overflow-y-auto px-2.5 pb-3" aria-label="Travinyx">
      <button className="tx-back" onClick={() => onPick("home")}>
        <Icon name="left" size={16} />
        Back to the planner
      </button>
      <div className="tx-brand">
        <i style={{ background: color }} />
        <div>
          <b>Travinyx</b>
          <small>Your business</small>
        </div>
      </div>
      <div className="tx-nav">
        {item("overview", "Overview", "gauge")}
        {item("markets", "Markets", "bars")}
        {item("ready", "Ready to call", "phone", ready > 0 ? <span className="tx-count">{ready}</span> : null)}
        {item("clients", "Clients", "user")}
        {item("content", "Content", "content")}
        {item("websites", "Websites", "browser")}
      </div>
      {space && (
        <div className="tx-nav mt-4">
          <button onClick={() => onPick(spacePlace(space.id))}>
            <Icon name="chat" size={16} />
            Notes
            <span className="tx-aside">Travinyx space</span>
          </button>
          <button onClick={() => onPick(`brain:${space.id}`)}>
            <Icon name="brain" size={16} />
            In the Brain
          </button>
        </div>
      )}
      <div className="flex-1" />
      <SyncLine />
    </nav>
  );
}

/* ---------- Home: one card, a line of numbers and the next 3 things ---------- */

export function TravinyxCard() {
  const ui = useUI();
  const tx = useTx();
  const color = useTxColor();
  // On a laptop Home fits the screen: this card comes last, so it shows the steps that fit and hides the rest whole.
  const wide = useWide();
  const box = useRef<HTMLUListElement>(null);
  const fits = useFitCount(box, wide, tx.steps.length, "li");
  const self = useRef<HTMLElement>(null);
  const whole = useFitsWhole(self, wide, tx.empty);
  if (tx.empty) return null;
  const wk = tx.n.week;
  return (
    <section ref={self} className={`${card} tx-homecard lg:flex lg:min-h-[88px] lg:flex-col lg:overflow-hidden ${whole ? "" : "invisible"}`}>
      <h2>
        <span>
          <i style={{ background: color }} />
          Travinyx
        </span>
        <button className="tx-link" onClick={() => ui.go("tx:overview")}>
          Open
        </button>
      </h2>
      <div className="tx-kline">
        <span className={wk.calls < CALL_TARGET / 3 ? "tx-bad" : ""}>
          <b>{wk.calls}</b>of {CALL_TARGET} calls this week
        </span>
        <span>
          <b>{wk.emails}</b>
          {s(wk.emails, "email", "emails")}
        </span>
        <span>
          <b>{tx.ready.length}</b>ready to call
        </span>
        <span>
          <b>{tx.clients.length}</b>
          {s(tx.clients.length, "client", "clients")}
        </span>
      </div>
      {tx.steps.length > 0 ? (
        <ul ref={box} className="lg:min-h-0 lg:flex-1 lg:overflow-hidden">
          {tx.steps.map((st, i) => (
            <li key={st.id} className={i >= fits ? "invisible" : ""}>
              <button onClick={() => ui.go(`tx:${st.go}`)}>
                <span className="tx-ic">
                  <Icon name={st.icon} size={12} />
                </span>
                <span className="tx-tt">
                  {st.title}
                  <small>{st.short}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted">Nothing waiting on you.</p>
      )}
    </section>
  );
}

/* ---------- the dashboard ---------- */

export function TravinyxView({ place, onMenu }: { place: TxPlace; onMenu: () => void }) {
  const ui = useUI();
  const tx = useTx(true);
  const path = place.slice(3).split("/").filter(Boolean);
  const go = (p: string) => ui.go(`tx:${p}`);
  // Forward when going deeper, back when going up a level.
  const [seen, setSeen] = useState({ now: place, dir: "fwd" as "fwd" | "back" });
  if (seen.now !== place) setSeen({ now: place, dir: place.length < seen.now.length && seen.now.startsWith(place) ? "back" : "fwd" });

  const [a, b, c] = path;
  const leadById = (id: string) => tx.sales.leads.find((l) => l.id === id);
  const firmById = (id: string) => tx.firms.find((f) => f.lead.id === id);
  const marketById = (id: string) => tx.rows.find((r) => r.m.id === id)?.m ?? tx.markets.find((m) => m.id === id);

  let trail: [string, string | null][] = [["Travinyx", "overview"]];
  let page: React.ReactNode;
  if (a === "markets" && b && marketById(b)) {
    const m = marketById(b)!;
    trail.push(["Markets", "markets"], [m.name, `markets/${b}`]);
    const l = c ? leadById(c) : undefined;
    if (l) {
      trail.push([l.data.name, null]);
      page = <FirmPage tx={tx} lead={l} firm={firmById(l.id)} />;
    } else page = <MarketPage tx={tx} m={m} row={tx.rows.find((r) => r.m.id === m.id)} go={go} />;
  } else if (a === "markets") {
    trail.push(["Markets", null]);
    page = <MarketsPage tx={tx} go={go} />;
  } else if (a === "ready" && b && leadById(b)) {
    const l = leadById(b)!;
    trail.push(["Ready to call", "ready"], [l.data.name, null]);
    page = <FirmPage tx={tx} lead={l} firm={firmById(l.id)} />;
  } else if (a === "ready") {
    trail.push(["Ready to call", null]);
    page = <ReadyPage tx={tx} go={go} />;
  } else if (a === "lead" && b && leadById(b)) {
    const l = leadById(b)!;
    trail.push([l.data.name, null]);
    page = <FirmPage tx={tx} lead={l} firm={firmById(l.id)} />;
  } else if (a === "clients") {
    trail.push(["Clients", null]);
    page = <ClientsPage />;
  } else if (a === "content") {
    trail.push(["Content", null]);
    page = <ContentPage tx={tx} />;
  } else if (a === "websites") {
    trail.push(["Websites", null]);
    page = <WebsitesPage tx={tx} />;
  } else {
    trail = [["Travinyx", null]];
    page = <Overview tx={tx} go={go} />;
  }

  const st = tx.sales.status;
  const warn = st === "offline" || (tx.sales.waiting > 0 && st !== "local");
  const stamp =
    st === "offline"
      ? "Can't reach the cloud, showing the last copy"
      : tx.sales.waiting > 0 && st !== "local"
        ? `${tx.sales.waiting} waiting to upload`
        : tx.synced
          ? `Data from ${shortDay(tx.synced, tx.today)}`
          : "";

  return (
    <div key={place} className="tx-main">
      <nav className="tx-trail" aria-label="Where you are">
        <button onClick={onMenu} className="-ml-1 mr-1 md:hidden" aria-label="Menu">
          <Icon name="menu" size={18} />
        </button>
        {trail.map(([label, to], i) =>
          to && i < trail.length - 1 ? (
            <span key={i} className="contents">
              <button onClick={() => go(to)}>{label}</button>
              <span className="tx-sep" aria-hidden>
                ›
              </span>
            </span>
          ) : (
            <span key={i} className="tx-here" aria-current="page">
              {label}
            </span>
          ),
        )}
        {stamp && <span className={`tx-stamp ${warn ? "tx-warn-text" : trail.length > 1 ? "max-md:hidden" : ""}`}>{stamp}</span>}
      </nav>
      <div className={`tx-lvl ${seen.dir === "back" ? "tx-in-back" : "tx-in-fwd"}`}>
        {tx.empty ? <NothingYet loading={st === "loading"} /> : page}
      </div>
    </div>
  );
}

function NothingYet({ loading }: { loading: boolean }) {
  return (
    <div className="tx-card max-w-[640px]">
      <h2>{loading ? "Loading" : "Nothing here yet"}</h2>
      <p className="tx-plain">
        {loading ? "Getting your leads and calls." : "The markets, leads and calls come from the laptop. Run the sales sync there once and they show here."}
      </p>
    </div>
  );
}

/* ---------- Overview ---------- */

function Overview({ tx, go }: { tx: Tx; go: (p: string) => void }) {
  const wk = tx.n.week;
  const contacted = tx.n.emails + tx.n.calls;
  const pct = Math.min(100, Math.round((wk.calls / CALL_TARGET) * 100));
  const sub = [
    `Week of ${shortDay(wk.start, tx.today)}: ${wk.calls} ${s(wk.calls, "call", "calls")} of ${CALL_TARGET} and ${wk.emails} ${s(wk.emails, "email", "emails")} so far.`,
    `${tx.ready.length} ${s(tx.ready.length, "firm is", "firms are")} ready to call, ${tx.late.length} ${s(tx.late.length, "follow-up is", "follow-ups are")} late, ${tx.clients.length} ${s(tx.clients.length, "client", "clients")}.`,
  ].join(" ");
  const kpis: { h: string; v: React.ReactNode; p: React.ReactNode; extra?: React.ReactNode; warn?: boolean }[] = [
    {
      h: "Calls this week",
      v: (
        <>
          {wk.calls}
          <small>of {CALL_TARGET}</small>
        </>
      ),
      p: `Week of ${shortDay(wk.start, tx.today)}. Your target is ${CALL_TARGET} a week.`,
      extra: (
        <div className="tx-meter">
          <i style={{ width: `${pct}%` }} />
        </div>
      ),
      warn: wk.calls < CALL_TARGET / 3,
    },
    {
      h: "Contacted",
      v: contacted,
      p: tx.n.since ? `Since ${shortDay(tx.n.since, tx.today)}: ${tx.n.emails} ${s(tx.n.emails, "email", "emails")}, ${tx.n.calls} ${s(tx.n.calls, "call", "calls")}` : "Nobody yet",
    },
    { h: "Replies", v: tx.n.replies, p: `From ${tx.n.emails} ${s(tx.n.emails, "email", "emails")} sent` },
    {
      h: "Talking",
      v: tx.n.talking.length,
      p: tx.n.talking.length
        ? tx.n.talking.slice(0, 2).map((t) => (
            <span key={t.lead.id} className="block">
              {t.lead.data.name}
              {t.on ? `, ${shortDay(t.on, tx.today)}` : ""}
            </span>
          ))
        : "Nobody yet",
    },
    { h: "Clients", v: tx.clients.length, p: tx.clients.map((c) => c.business || c.name).join(", ") || "None yet" },
  ];
  return (
    <>
      <div className="tx-title-row">
        <div>
          <h1 className="tx-h1">Travinyx</h1>
          <p className="tx-sub">{sub}</p>
        </div>
        {tx.ready.length > 0 && (
          <button className="tx-btn" onClick={() => go("ready")}>
            Start calling
          </button>
        )}
      </div>
      <div className="tx-kpis">
        {kpis.map((k) => (
          <div key={k.h} className={`tx-kpi ${k.warn ? "tx-warn" : ""}`}>
            <h3>{k.h}</h3>
            <div className="tx-kpi-v">{k.v}</div>
            <p>{k.p}</p>
            {k.extra}
          </div>
        ))}
      </div>
      <div className="tx-ov-grid">
        <div className="tx-card">
          <h2>Emails and calls each week</h2>
          <WeekChart weeks={tx.n.weeks} today={tx.today} />
        </div>
        <div className="tx-col">
          <div className="tx-card">
            <h2>What to do next</h2>
            {tx.steps.length === 0 && <p className="tx-empty">Nothing waiting on you.</p>}
            <ul className="tx-nextlist">
              {tx.steps.map((st, i) => (
                <li key={st.id}>
                  <span className="tx-n">{i + 1}</span>
                  <button className="tx-t" onClick={() => go(st.go)}>
                    <b>{st.title}</b>
                    <span>{st.sub}</span>
                  </button>
                  {st.go === "ready" && (
                    <button className="tx-btn tx-btn-sm" onClick={() => go("ready")}>
                      Start calling
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
          {tx.late.length > 0 && <LateCard tx={tx} />}
        </div>
      </div>
      {tx.rows.length > 0 && (
        <section className="tx-section">
          <h2>
            Markets at calls <small>{tx.rows.length}</small>
          </h2>
          {tx.rows.map((r) => (
            <MarketTrack key={r.m.id} r={r} go={go} />
          ))}
          {tx.markets.length > tx.rows.length && (
            <p className="mt-2.5">
              <button className="tx-link" onClick={() => go("markets")}>
                All {tx.markets.length} markets
              </button>
            </p>
          )}
        </section>
      )}
    </>
  );
}

function WeekChart({ weeks, today }: { weeks: Tx["n"]["weeks"]; today: string }) {
  const most = Math.max(4, ...weeks.map((w) => w.emails + w.calls));
  const step = [1, 2, 5, 10, 20, 50, 100].find((x) => most / x <= 4) ?? 100;
  const top = Math.ceil(most / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return (
    <>
      <div className="tx-chart">
        <div className="tx-yax">
          {ticks.map((v) => (
            <span key={v} style={{ top: `${(1 - v / top) * 100}%` }}>
              {v}
            </span>
          ))}
        </div>
        <div className="tx-plot">
          {ticks.slice(1).map((v) => (
            <i key={v} className="tx-gl" style={{ top: `${(1 - v / top) * 100}%` }} />
          ))}
          {weeks.map((w) => {
            const t = w.emails + w.calls;
            return (
              <div key={w.start} className="tx-bar" title={`Week of ${shortDay(w.start, today)}: ${w.emails} ${s(w.emails, "email", "emails")}, ${w.calls} ${s(w.calls, "call", "calls")}`}>
                {w.calls > 0 && <i className="tx-c" style={{ height: `${(w.calls / top) * 100}%` }} />}
                {w.emails > 0 && <i className="tx-e" style={{ height: `${(w.emails / top) * 100}%` }} />}
                {t > 0 && <b style={{ bottom: `calc(${(t / top) * 100}% + 3px)` }}>{t}</b>}
              </div>
            );
          })}
        </div>
        <div className="tx-xax">
          {weeks.map((w, i) => (
            <span key={w.start}>{i % 2 === 0 || i === weeks.length - 1 ? shortDay(w.start, today).replace(/ \d{4}$/, "") : ""}</span>
          ))}
        </div>
      </div>
      <div className="tx-chart-key">
        <span>
          <i style={{ background: "color-mix(in srgb, var(--accent) 45%, var(--surface))" }} />
          Emails
        </span>
        <span>
          <i style={{ background: "var(--accent)" }} />
          Calls
        </span>
        <span className="tx-from">From contact-log.csv and the calls you log here</span>
      </div>
    </>
  );
}

function LateCard({ tx }: { tx: Tx }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="tx-card" id="late">
      <h2>
        Late follow-ups <span className="tabular-nums text-danger">{tx.late.length}</span>
      </h2>
      <ul className="tx-fu">
        {tx.late.map((f) => {
          const late = Math.round((Date.parse(tx.today) - Date.parse(f.due)) / 86400000);
          return (
            <li key={f.lead_id}>
              <button onClick={() => setOpen(open === f.lead_id ? null : f.lead_id)} aria-expanded={open === f.lead_id}>
                <span>
                  {f.name}
                  <small>{f.what}</small>
                </span>
                <span className="tx-late">
                  {late} {s(late, "day", "days")} late
                </span>
              </button>
              {open === f.lead_id && (
                <div className="tx-acts">
                  <button className="tx-btn tx-btn-sm" onClick={() => tx.sales.logIt(f.lead_id, "sent", { channel: "email" })}>
                    Sent it
                  </button>
                  <button className="tx-btn tx-btn-sm tx-btn-ghost" onClick={() => tx.sales.logIt(f.lead_id, "skipped", { channel: "email" })}>
                    Skip this one
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A market at calls: its four stages, how many firms are in each now. */
function MarketTrack({ r, go }: { r: MarketRow; go: (p: string) => void }) {
  const furthest = Math.max(0, ...CALL_STAGES.map((st, i) => (r.counts[st] > 0 ? i : -1)));
  return (
    <button className="tx-mrow" onClick={() => go(`markets/${r.m.id}`)}>
      <div>
        <h3>{r.m.name}</h3>
        {r.m.seg && <p>{r.m.seg}</p>}
      </div>
      <div>
        <div className="tx-track" aria-hidden>
          {CALL_STAGES.map((st, i) => (
            <i key={st} className={i <= furthest ? "tx-on" : ""} />
          ))}
        </div>
        <div className="tx-track-l">
          {CALL_STAGES.map((st, i) => (
            <span key={st} className={i <= furthest ? "tx-on" : ""}>
              <b>{r.counts[st]}</b>
              {STAGE_NAME[st]}
            </span>
          ))}
        </div>
      </div>
    </button>
  );
}

function WarningChips({ w, today }: { w: Warnings; today: string }) {
  const lines = warningLines(w, today);
  if (!lines.length) return null;
  return (
    <div className="tx-warns">
      {lines.map((l) => (
        <span key={l.key} className={l.tone === "stop" ? "tx-w-stop" : l.tone === "warn" ? "tx-w-warn" : ""}>
          {l.text}
        </span>
      ))}
    </div>
  );
}

/* ---------- Markets ---------- */

function MarketsPage({ tx, go }: { tx: Tx; go: (p: string) => void }) {
  const called = tx.firms.filter((f) => f.last?.channel === "call").length;
  const sub = `${tx.rows.length} ${s(tx.rows.length, "market is", "markets are")} at calls. ${tx.ready.length} ${s(tx.ready.length, "firm is", "firms are")} ready to call, ${
    called ? `and ${called} ${s(called, "has", "have")} been called.` : "and none is logged as called yet."
  }`;
  const reachDots = (m: TxMarket) => (
    <span className="tx-mini" aria-label={m.group === "wait" ? "Not researched yet" : `Got to ${["Research", "Screened", "Shortlisted"][Math.min(2, m.reach)]}`}>
      {[0, 1, 2].map((i) => (
        <i key={i} className={m.group !== "wait" && i <= m.reach ? "tx-was" : ""} />
      ))}
    </span>
  );
  return (
    <>
      <div className="tx-title-row">
        <div>
          <h1 className="tx-h1">Markets</h1>
          <p className="tx-sub">{sub}</p>
        </div>
        {tx.ready.length > 0 && (
          <button className="tx-btn" onClick={() => go("ready")}>
            Start calling
          </button>
        )}
      </div>
      {MARKET_GROUPS.map((g) => {
        if (g.key === "calls") {
          return tx.rows.length ? (
            <section key={g.key} className="tx-section">
              <h2>
                {g.title} <small>{tx.rows.length}</small>
              </h2>
              {tx.rows.map((r) => (
                <MarketTrack key={r.m.id} r={r} go={go} />
              ))}
            </section>
          ) : null;
        }
        const ms = tx.markets.filter((m) => m.group === g.key);
        if (!ms.length) return null;
        return (
          <section key={g.key} className="tx-section">
            <h2>
              {g.title} <small>{ms.length}</small>
              <small>{g.about}</small>
            </h2>
            <div className="tx-list tx-plainlist">
              {ms.map((m) => (
                <button key={m.id} onClick={() => go(`markets/${m.id}`)} style={{ gridTemplateColumns: "minmax(200px, 1fr) 2fr 70px" }}>
                  <span className="tx-nm">{m.name}</span>
                  <span className="tx-why">{m.verdict}</span>
                  {reachDots(m)}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

const STATE_PILL: Record<FirmState, [string, string]> = {
  ready: ["tx-go", "Ready to call"],
  contacted: ["tx-off", "Contacted"],
  talking: ["tx-go", "Talking"],
  client: ["tx-go", "Client"],
  tps: ["tx-stop", "On TPS, don't call"],
  screen: ["tx-hold", "Needs a TPS check"],
  unchecked: ["tx-hold", "Not checked yet"],
  out: ["tx-off", "Not calling"],
};

/** The pill on a firm: where it is, or the last call's outcome once it's been called. */
function pillFor(f: Firm): [string, string] {
  if (f.state === "contacted" && f.last) {
    const o = f.last.outcome;
    return ["tx-off", o === "not interested" ? "Not interested" : o === "call back" ? "Call back" : o[0].toUpperCase() + o.slice(1)];
  }
  if (f.state === "ready" && lowConfidence(f)) return ["tx-hold", "Confirm still trading"];
  return STATE_PILL[f.state];
}

function firmWhy(f: Firm, today: string): string {
  const l = f.lead;
  if (f.state === "ready") return f.until ? `TPS clear until ${shortDay(f.until, today)}` : "TPS clear";
  if (f.state === "tps") return "Registered with TPS or CTPS";
  if (f.state === "screen") return f.until && today > f.until ? `TPS check ran out on ${shortDay(f.until, today)}` : "Not screened yet";
  if (f.state === "unchecked") return l.data.verify ?? "Not checked yet";
  if (f.last) return `${f.last.outcome[0].toUpperCase()}${f.last.outcome.slice(1)}, ${shortDay(dayOf(f.last.created_at), today)}${f.last.next_date ? `. Next: ${shortDay(f.last.next_date, today)}` : ""}`;
  return l.data.lost_reason ?? "";
}

function FirmRows({ firms, base, today, go }: { firms: Firm[]; base: string; today: string; go: (p: string) => void }) {
  return (
    <div className="tx-list tx-firms">
      {firms.map((f) => {
        const [cls, txt] = pillFor(f);
        const sub = [townOf(f.lead.data.area), f.lead.data.software].filter(Boolean).join(" · ");
        return (
          <button key={f.lead.id} onClick={() => go(`${base}/${f.lead.id}`)}>
            <span className="tx-nm">
              {f.lead.data.name}
              {sub && <small>{sub}</small>}
            </span>
            <span className="tx-ph">{f.state !== "tps" ? f.lead.data.phone : ""}</span>
            <span className="tx-why">{firmWhy(f, today)}</span>
            <span className={`tx-pill ${cls}`}>{txt}</span>
          </button>
        );
      })}
    </div>
  );
}

function MarketPage({ tx, m, row, go }: { tx: Tx; m: TxMarket; row?: MarketRow; go: (p: string) => void }) {
  const firstFull = row ? (CALL_STAGES.find((st) => row.counts[st] > 0) ?? "ready") : "ready";
  const [stage, setStage] = useState<CallStage>(firstFull);
  const [showLeft, setShowLeft] = useState(false);
  const head = (
    <div className="tx-title-row">
      <div>
        <h1 className="tx-h1">{m.name}</h1>
        <p className="tx-sub">{m.seg ?? MARKET_GROUPS.find((g) => g.key === m.group)?.about}</p>
        {m.test && <p className="tx-sub2">You&apos;re testing: {m.test.replace(/^./, (x) => x.toLowerCase())}</p>}
      </div>
    </div>
  );
  if (!row) {
    return (
      <>
        {head}
        <section className="tx-section">
          <div className="tx-card max-w-[760px]">
            <h2>{m.group === "wait" ? "Not looked at yet" : "Where it stopped"}</h2>
            <p className="text-[15px] leading-relaxed text-ink">{m.verdict}</p>
          </div>
        </section>
      </>
    );
  }
  const inStage = row.firms.filter((f) => f.state === stage);
  const notReady = row.firms.filter((f) => f.state === "tps" || f.state === "screen" || f.state === "unchecked");
  return (
    <>
      {head}
      <div className="tx-stages">
        {CALL_STAGES.map((st) => (
          <button key={st} className={row.counts[st] > 0 ? "tx-on" : ""} aria-pressed={stage === st} onClick={() => setStage(st)}>
            <span />
            <span className="tx-nm">{STAGE_NAME[st]}</span>
            <span className="tx-ct">{row.counts[st]}</span>
          </button>
        ))}
      </div>
      <WarningChips w={row.warnings} today={tx.today} />
      <section className="tx-section">
        <h2>
          {STAGE_NAME[stage]} <small>{inStage.length}</small>
        </h2>
        {inStage.length ? <FirmRows firms={inStage} base={`markets/${m.id}`} today={tx.today} go={go} /> : <p className="tx-empty px-0.5">Nobody is at {STAGE_NAME[stage].toLowerCase()} yet.</p>}
      </section>
      {notReady.length > 0 && (
        <section className="tx-section">
          <h2>
            Not ready to call <small>{notReady.length}</small>
          </h2>
          <FirmRows firms={notReady} base={`markets/${m.id}`} today={tx.today} go={go} />
        </section>
      )}
      {m.left_off && m.left_off.length > 0 && (
        <section className="tx-section">
          <h2>
            <button className="hover:text-ink" onClick={() => setShowLeft(!showLeft)} aria-expanded={showLeft}>
              {showLeft ? "Hide" : "Show"} the {m.left_off.length} left off at the check
            </button>
          </h2>
          {showLeft && (
            <div className="tx-list tx-plainlist">
              {m.left_off.map((x, i) => (
                <div key={`${x.name}-${i}`}>
                  <span className="tx-nm">{x.name}</span>
                  <span className="tx-why">{x.reason}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

/* ---------- Ready to call ---------- */

function ReadyPage({ tx, go }: { tx: Tx; go: (p: string) => void }) {
  const days = [...new Set(tx.ready.map((f) => (f.lead.tps ? f.lead.tps_at : f.lead.data.screened_date)).filter(Boolean))] as string[];
  const until = tx.warnings.runsOut;
  const sub = tx.ready.length
    ? `${tx.ready.length} ${s(tx.ready.length, "firm", "firms")} cleared${days.length === 1 ? ` on TPSCheck on ${shortDay(days[0], tx.today)}` : ""}${until ? `, good until ${shortDay(until, tx.today)}` : ""}. None of them has been called yet.`
    : "Nobody is cleared to call right now.";
  const waiting = tx.firms.filter((f) => f.state === "screen");
  return (
    <>
      <div className="tx-title-row">
        <div>
          <h1 className="tx-h1">Ready to call</h1>
          <p className="tx-sub">{sub}</p>
        </div>
      </div>
      <WarningChips w={tx.warnings} today={tx.today} />
      {tx.rows
        .filter((r) => r.counts.ready > 0)
        .map((r) => {
          const list = r.firms.filter((f) => f.state === "ready");
          return (
            <section key={r.m.id} className="tx-section">
              <h2>
                {r.m.name} <small>{list.length}</small>
              </h2>
              <FirmRows firms={list} base="ready" today={tx.today} go={go} />
            </section>
          );
        })}
      {waiting.length > 0 && (
        <section className="tx-section">
          <h2>
            Waiting for a TPS check <small>{waiting.length}</small>
          </h2>
          <FirmRows firms={waiting} base="ready" today={tx.today} go={go} />
        </section>
      )}
    </>
  );
}

/* ---------- one firm ---------- */

const OUTCOME_SAID: Record<string, string> = {
  talked: "talked. It's in Talking now",
  "no answer": "no answer",
  voicemail: "voicemail",
  gatekeeper: "gatekeeper",
  "not interested": "not interested",
  "call back": "call back",
};

function FirmPage({ tx, lead, firm }: { tx: Tx; lead: Lead; firm?: Firm }) {
  const [note, setNote] = useState("");
  const [backOn, setBackOn] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const l = lead;
  const market = firm ? (tx.rows.find((r) => r.m.id === firm.market)?.m ?? null) : null;
  const sheet = firm ? sheetFor(l, tx.sales.board?.tx?.scripts?.[firm.market]) : null;
  const before = firm ? beforeDial(tx.sales.board?.tx?.scripts?.[firm.market]?.before) : null;
  const state: FirmState = firm?.state ?? (l.stage === "talking" || l.stage === "proposal" ? "talking" : l.stage === "won" ? "client" : l.stage === "contacted" ? "contacted" : "out");
  const [pillCls, pillTxt] = firm ? pillFor(firm) : STATE_PILL[state];
  const tps = tpsState(l);
  const screened = l.tps ? l.tps_at : (l.data.screened_date ?? null);
  const until = firm?.until ?? (screened ? goodUntil(screened) : null);
  const canCall = (state === "ready" || state === "contacted" || state === "talking" || state === "client") && !!l.data.phone && tps !== "listed";
  const talking = state === "talking" || state === "client";
  const history = tx.sales.log.filter((e) => e.lead_id === l.id).sort((x, y) => y.created_at.localeCompare(x.created_at));

  const log = (outcome: string, nextDate: string | null = null) => {
    tx.sales.logIt(l.id, outcome, { note, nextDate });
    setDone(nextDate ? `Logged. ${talking ? "Next step" : "Call back"} on ${shortDay(nextDate, tx.today)}.` : `Logged: ${OUTCOME_SAID[outcome] ?? outcome}.`);
    setNote("");
    setBackOn(null);
  };

  const tpsLine =
    tps === "listed"
      ? "On the register: don't call"
      : tps === "clear" && screened
        ? until && tx.today > until
          ? `Clear on ${shortDay(screened, tx.today)}, ran out ${shortDay(until, tx.today)}`
          : `Clear on ${shortDay(screened, tx.today)}, good until ${shortDay(until ?? screened, tx.today)}`
        : "Not checked";

  return (
    <>
      <div className="tx-title-row">
        <div>
          <h1 className="tx-h1">{l.data.name}</h1>
          <p className="tx-sub">{[market?.name ?? l.data.group, townOf(l.data.area), l.data.software && `on ${l.data.software}`].filter(Boolean).join(" · ")}</p>
        </div>
        <span className={`tx-pill tx-big ${pillCls}`}>{pillTxt}</span>
      </div>
      <div className="tx-firm-grid">
        <div className="tx-card">
          {sheet ? (
            <>
              <h2>Opener</h2>
              <blockquote className="tx-opener">{sheet.opener}</blockquote>
              {sheet.then.map((t) => (
                <p key={t} className="tx-then">
                  {t}
                </p>
              ))}
              {sheet.questions.length > 0 && (
                <>
                  <h3>Questions</h3>
                  <ol className="tx-q">
                    {sheet.questions.map(([q, why]) => (
                      <li key={q}>
                        {q}
                        <span>{why}</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </>
          ) : talking ? (
            <>
              <h2>About them</h2>
              <p className="tx-plain">{l.data.problem || "Nothing noted about them yet."}</p>
            </>
          ) : (
            <>
              <h2>{l.data.call_opener ? "What to say" : "About them"}</h2>
              {l.data.problem && <p className="tx-then">{l.data.problem}</p>}
              {l.data.call_opener && <blockquote className="tx-opener mt-3">{l.data.call_opener}</blockquote>}
              {l.data.call_question && (
                <>
                  <h3>Your one question</h3>
                  <p className="text-[14px] font-medium text-ink">{l.data.call_question}</p>
                </>
              )}
              {!l.data.problem && !l.data.call_opener && <p className="tx-empty">No call sheet for this one.</p>}
            </>
          )}
        </div>
        <div className="tx-col">
          <div className="tx-card">
            <h2>Call</h2>
            {canCall ? (
              <a className="tx-btn tx-btn-wide tabular-nums" href={`tel:${l.data.phone.replace(/[^\d+]/g, "")}`}>
                <Icon name="phone" size={15} /> Call {l.data.phone}
              </a>
            ) : state === "screen" ? (
              <div>
                <p className="tx-plain">Check {l.data.phone} against TPS and CTPS before calling.</p>
                <div className="tx-log mt-2.5">
                  <button className="tx-btn tx-btn-sm" onClick={() => tx.sales.setTps(l.id, "clear")}>
                    Not on either list
                  </button>
                  <button className="tx-btn tx-btn-sm tx-btn-ghost" onClick={() => tx.sales.setTps(l.id, "listed")}>
                    On TPS or CTPS
                  </button>
                </div>
              </div>
            ) : (
              <p className="tx-plain">{state === "tps" ? "Registered with TPS or CTPS, so it can't be called." : state === "unchecked" ? `Not checked yet: ${l.data.verify}.` : "Not one to call."}</p>
            )}
            <dl className="tx-kv">
              <dt>TPS</dt>
              <dd>{tpsLine}</dd>
              {l.data.software && (
                <>
                  <dt>Software</dt>
                  <dd>{l.data.software}</dd>
                </>
              )}
              <dt>Town</dt>
              <dd>{l.data.area || "Not known"}</dd>
              {firm && lowConfidence(firm) && (
                <>
                  <dt>Check</dt>
                  <dd>Confirm they still trade</dd>
                </>
              )}
            </dl>
            {canCall && done && (
              <p className="tx-done">
                {done}{" "}
                <button className="tx-link ml-1" onClick={() => setDone(null)}>
                  Log another call
                </button>
              </p>
            )}
            {canCall && !done && (
              <>
                {/* Notes first: typed during the call, saved with the outcome tapped at the end. */}
                <h3>What they said</h3>
                <textarea className="tx-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="In their words, as they say it" />
                <h3>How did it go?</h3>
                <div className="tx-log">
                  <button className="tx-btn tx-btn-sm" onClick={() => log("talked")}>
                    Talked
                  </button>
                  {(["no answer", "voicemail", "gatekeeper", "not interested"] as const).map((o) => (
                    <button key={o} className="tx-btn tx-btn-sm tx-btn-ghost" onClick={() => log(o)}>
                      {o[0].toUpperCase() + o.slice(1)}
                    </button>
                  ))}
                  <button className="tx-btn tx-btn-sm tx-btn-ghost" onClick={() => setBackOn(backOn === null ? "" : null)} aria-expanded={backOn !== null}>
                    {talking ? "Next step on..." : "Call back on..."}
                  </button>
                </div>
                {backOn !== null && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input type="date" min={tx.today} value={backOn} onChange={(e) => setBackOn(e.target.value)} className="rounded-[var(--radius-md)] border border-line bg-surface px-2 py-1 text-[13px]" />
                    <button className="tx-btn tx-btn-sm" disabled={!backOn} onClick={() => log("call back", backOn)}>
                      Save
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          {history.length > 0 && (
            <div className="tx-card">
              <h2>{history.some((e) => e.channel === "email") ? "Calls and emails" : "Calls"}</h2>
              <ul className="tx-hist">
                {history.slice(0, 8).map((e) => (
                  <li key={e.id}>
                    <b>{e.outcome[0].toUpperCase() + e.outcome.slice(1)}</b>, {shortDay(dayOf(e.created_at), tx.today)}
                    {e.next_date ? `. Next: ${shortDay(e.next_date, tx.today)}` : ""}
                    {e.note && <span>{e.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {before && (
            <div className="tx-card">
              <h2>Before you dial</h2>
              <p className="tx-plain">{before}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------- Clients, Content, Websites ---------- */

function ClientsPage() {
  const state = useAppState();
  const ui = useUI();
  const clients = (state.clients ?? []).filter((c) => c.stage === "client");
  const projectsOf = (id: string) => sortProjects((state.projects ?? []).filter((p) => p.clientId === id));
  const parts = (projectId: string) => {
    const p = (state.projects ?? []).find((x) => x.id === projectId)!;
    const all = projectTasks(state, projectId);
    const rows = p.features.length
      ? p.features.map((f) => ({ id: f.id, title: f.title, tasks: all.filter((t) => t.featureId === f.id) }))
      : [{ id: p.id, title: p.name, tasks: all }];
    return rows.map((r) => ({ ...r, done: r.tasks.filter((t) => t.status === "done").length, next: nextUp(r.tasks) }));
  };
  if (!clients.length) {
    return (
      <>
        <h1 className="tx-h1">Clients</h1>
        <p className="tx-sub">No clients yet.</p>
      </>
    );
  }
  const one = clients.length === 1 ? clients[0] : null;
  const totals = clients.flatMap((c) => projectsOf(c.id).flatMap((p) => parts(p.id)));
  const done = totals.reduce((n, r) => n + r.done, 0);
  const total = totals.reduce((n, r) => n + r.tasks.length, 0);
  return (
    <>
      <div className="tx-title-row">
        <div>
          <h1 className="tx-h1">{one ? one.business || one.name : "Clients"}</h1>
          <p className="tx-sub">
            {one ? `${one.name ? `${one.name}. ` : ""}` : `${clients.length} clients. `}
            {done} of {total} tasks done.
          </p>
        </div>
        {one && (
          <button className="tx-btn tx-btn-ghost" onClick={() => ui.go(`client:${one.id}`)}>
            Open client page
          </button>
        )}
      </div>
      {clients.map((c) =>
        projectsOf(c.id).map((p) => {
          const rows = parts(p.id);
          return (
            <section key={p.id} className="tx-section">
              <h2>
                {one ? p.name : `${c.business || c.name}: ${p.name}`} <small>{rows.length} {s(rows.length, "part", "parts")}</small>
              </h2>
              <div className="tx-list">
                {rows.map((r) => (
                  <button key={r.id} className="tx-prow" onClick={() => ui.go(r.id === p.id ? `project:${p.id}` : `project:${p.id}/${r.id}`)}>
                    <span className="tx-nm">{r.title}</span>
                    <span className="tx-bar" aria-hidden>
                      <i style={{ width: `${r.tasks.length ? Math.round((r.done / r.tasks.length) * 100) : 0}%` }} />
                    </span>
                    <span className="tx-ct">
                      {r.done} of {r.tasks.length}
                    </span>
                    <span className="tx-next">{r.next ? `Next: ${r.next.title}` : r.tasks.length ? "All done" : "No tasks yet"}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        }),
      )}
    </>
  );
}

function ContentPage({ tx }: { tx: Tx }) {
  const state = useAppState();
  const ui = useUI();
  const space = state.lists.find((l) => l.name.toLowerCase() === "travinyx");
  const posting = /post|content|social/i;
  const routines = (state.routines ?? []).filter((r) => r.active && r.listId === space?.id && posting.test(r.title));
  const ahead = (id: string) => state.tasks.filter((t) => t.routineId === id && t.status === "todo" && (t.day ?? "") >= tx.today).length;
  const tasks = state.tasks.filter((t) => !t.routineId && t.status === "todo" && t.listId === space?.id && posting.test(t.title));
  const notes = tx.sales.board?.tx?.content ?? [];
  return (
    <>
      <h1 className="tx-h1">Content</h1>
      <p className="tx-sub">Your posting blocks, and what Claude keeps in mind when it writes for Travinyx and Kash.</p>
      <section className="tx-section">
        <h2>
          Posting blocks <small>{routines.length + tasks.length}</small>
        </h2>
        {routines.length + tasks.length === 0 ? (
          <p className="tx-empty px-0.5">No posting blocks in the Travinyx space.</p>
        ) : (
          <div className="tx-list tx-plainlist">
            {routines.map((r) => (
              <button key={r.id} onClick={() => ui.openRoutine(r.id)}>
                <span className="tx-nm">{r.title}</span>
                <span className="tx-why">
                  Routine. {ahead(r.id)} booked from today
                </span>
              </button>
            ))}
            {tasks.map((t) => (
              <button key={t.id} onClick={() => ui.openEdit(t.id)}>
                <span className="tx-nm">{t.title}</span>
                <span className="tx-why">{t.day ? `To do, ${shortDay(t.day, tx.today)}` : "To do"}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      {notes.length > 0 && (
        <section className="tx-section">
          <h2>
            What Claude keeps in mind <small>{notes.length}</small>
          </h2>
          <div className="tx-list tx-plainlist">
            {notes.map((n) => (
              <div key={n.title}>
                <span className="tx-nm">{n.title}</span>
                <span className="tx-why">{n.body}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function WebsitesPage({ tx }: { tx: Tx }) {
  const all = tx.sales.board?.tx?.websites ?? [];
  const groups: [string, typeof all][] = [
    ["Sites and mockups", all.filter((w) => !w.rule)],
    ["How Claude builds them", all.filter((w) => w.rule)],
  ];
  return (
    <>
      <h1 className="tx-h1">Websites</h1>
      <p className="tx-sub">The demo sites and client mockups, and how Claude builds them, from Claude&apos;s memory.</p>
      {all.length === 0 && <p className="tx-empty mt-6">Nothing yet. The laptop&apos;s sales sync fills this in.</p>}
      {groups.map(([title, items]) =>
        items.length ? (
          <section key={title} className="tx-section">
            <h2>
              {title} <small>{items.length}</small>
            </h2>
            <div className="tx-list tx-plainlist">
              {items.map((w) => (
                <div key={w.title}>
                  <span className="tx-nm">{w.title}</span>
                  <span className="tx-why">{w.body}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null,
      )}
    </>
  );
}
