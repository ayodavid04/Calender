"use client";

import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store";
import { fmtTime, todayYmd } from "@/lib/dates";
import { useSales } from "@/lib/sales";
import {
  STAGES,
  callGate,
  viewOf,
  daysLate,
  followupsDue,
  pickCalls,
  writtenGate,
  type Board,
  type CallPick,
  type Gate,
  type Lead,
  type Stage,
  type View,
} from "@/lib/salesCore";
import { Icon } from "./Icon";
import { useNow, usePref, useUI } from "./ui";

type Tab = "clients" | "talking" | "outreach" | "ready" | "leads" | "markets" | "today" | "agents";

/** The stages in David's order, finished at the top, raw at the bottom. Every one is the same leads, filtered. */
const STAGE_TABS: { id: Exclude<View, "parked">; title: string; about: string; empty: string }[] = [
  { id: "clients", title: "Clients", about: "Won. Their work lives on their client page.", empty: "No clients from the pipeline yet." },
  { id: "talking", title: "Talking", about: "Had a real conversation, or a quote is out. These are the ones that matter.", empty: 'Nobody yet. Logging "talked" on a call puts them here.' },
  { id: "outreach", title: "Outreach", about: "Contacted, no conversation yet: called, emailed, follow-ups due.", empty: "Nobody contacted yet." },
  { id: "ready", title: "Ready", about: "Checked and cleared to call. Start here in a call block.", empty: "Nobody cleared to call. Screen some numbers on TPSCheck first." },
  { id: "leads", title: "Leads", about: "Found, not ready yet: number not screened, or calls not allowed.", empty: "No raw leads." },
];

const card = "rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5 md:px-5 md:py-4";
const cardTitle = "mb-2.5 flex items-center justify-between gap-2 text-[13px] font-medium text-muted";
const btn = "rounded-[var(--radius-md)] border border-line-strong bg-surface px-2.5 py-[5px] text-[12.5px] font-medium text-ink-2 hover:border-accent hover:text-accent disabled:hover:border-line-strong disabled:hover:text-ink-2";
const btnPri = "rounded-[var(--radius-md)] border border-accent bg-accent px-2.5 py-[5px] text-[12.5px] font-medium text-accent-ink hover:brightness-110";

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const plusMin = (t: string, m: number) => {
  const x = toMin(t) + m;
  return `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};

/**
 * Travinyx sales, opened from "Sales" under the Travinyx space: today's calls, follow-ups and what's waiting on
 * David, the pipeline, which markets to go after, and what the Travinyx agents last did. Actions first, no stat tiles.
 */
export function SalesView({ onMenu }: { onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const weekday = new Date(now).getDay();
  const sales = useSales();
  const [savedTab, setTab] = usePref<Tab | "pipeline">("salesTab", "ready");
  const tab: Tab = savedTab === "pipeline" ? "ready" : savedTab;
  const travinyx = state.lists.find((l) => l.name.toLowerCase() === "travinyx");

  // The call block: today's Travinyx block with "call" in its name, the one on now or the next.
  const block = useMemo(() => {
    const blocks = state.tasks
      .filter((t) => t.day === today && t.time && /call|dial/i.test(t.title) && (!travinyx || t.listId === travinyx.id))
      .map((t) => ({ from: toMin(t.time!), to: toMin(t.time!) + t.duration, time: t.time!, end: plusMin(t.time!, t.duration) }))
      .sort((a, b) => a.from - b.from);
    const mins = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    return blocks.find((b) => b.to > mins) ?? null;
  }, [state.tasks, today, travinyx, now]);

  const picks = useMemo(() => pickCalls(sales.leads, sales.log, today, weekday, block), [sales.leads, sales.log, today, weekday, block]);
  const followups = useMemo(() => followupsDue(sales.board, sales.leads, sales.log, today), [sales.board, sales.leads, sales.log, today]);
  const waitingOn = sales.board?.waiting ?? [];
  const clients = useMemo(() => (state.clients ?? []).filter((c) => c.stage === "client"), [state.clients]);
  const views = useMemo(() => {
    const m: Record<View, Lead[]> = { clients: [], talking: [], outreach: [], ready: [], leads: [], parked: [] };
    for (const l of sales.leads) m[viewOf(l)].push(l);
    for (const k of Object.keys(m) as View[]) m[k].sort((a, b) => b.data.score - a.data.score || a.data.name.localeCompare(b.data.name));
    return m;
  }, [sales.leads]);

  const lede = [
    block ? `Call block ${fmtTime(block.time)} to ${fmtTime(block.end)}.` : "No call block left today.",
    `${picks.length} lead${picks.length === 1 ? "" : "s"} ready,`,
    `${followups.length} follow-up${followups.length === 1 ? "" : "s"} due,`,
  ].join(" ");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mx-auto w-full max-w-[1480px] px-4 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pt-6">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">Travinyx sales</h1>
          <button onClick={onMenu} className="-mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Menu">
            <Icon name="menu" />
          </button>
        </div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">
          {lede}{" "}
          <button onClick={() => setTab("today")} className="font-medium text-accent hover:underline">
            {waitingOn.length} thing{waitingOn.length === 1 ? "" : "s"} waiting on you
          </button>
          .
          {sales.status === "offline" && <span className="ml-2 font-medium text-warn">Can&apos;t reach the cloud, showing the last copy</span>}
          {sales.waiting > 0 && sales.status !== "local" && <span className="ml-2 font-medium text-warn">{sales.waiting} waiting to upload</span>}
        </p>
        <nav className="thin-scroll mt-4 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
          {(
            [
              ...STAGE_TABS.map((t) => [t.id, t.title, views[t.id].length + (t.id === "clients" ? clients.length : 0)]),
              ["markets", "Markets", sales.board?.markets.length ?? null],
              null,
              ["today", "Today", null],
              ["agents", "Agents", sales.board?.agents.length ?? null],
            ] as ([Tab, string, number | null] | null)[]
          ).map((t, i) =>
            t === null ? (
              <span key={`gap${i}`} aria-hidden className="mx-1.5 my-2 w-px shrink-0 bg-line" />
            ) : (
              <button
                key={t[0]}
                role="tab"
                aria-selected={tab === t[0]}
                onClick={() => setTab(t[0])}
                className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${tab === t[0] ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}
              >
                {t[1]}
                {t[2] != null && <span className="ml-1.5 text-[12px] tabular-nums text-muted">{t[2]}</span>}
              </button>
            ),
          )}
        </nav>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] pt-4 md:px-8 md:pb-10">
        <div className="mx-auto w-full max-w-[1480px]">
          {sales.status === "local" && <p className="text-[13.5px] text-muted">Sales needs the cloud: sign in to see your leads.</p>}
          {sales.status === "loading" && sales.leads.length === 0 && <p className="text-[13.5px] text-muted">Loading your leads...</p>}
          {sales.status !== "local" && !(sales.status === "loading" && sales.leads.length === 0) && (
            <>
              {tab === "today" && (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(380px,0.75fr)]">
                  <CallsCard picks={picks} sales={sales} block={!!block} />
                  <div className="flex min-w-0 flex-col gap-4">
                    <WaitingCard items={waitingOn} onTask={(title) => ui.openNew({ title, listId: travinyx?.id })} />
                    <FollowupsCard items={followups} today={today} onLog={(id, outcome) => sales.logIt(id, outcome, { channel: "email" })} />
                  </div>
                </div>
              )}
              {STAGE_TABS.some((t) => t.id === tab) && (
                <StageView
                  stage={STAGE_TABS.find((t) => t.id === tab)!}
                  leads={views[tab as Exclude<View, "parked">]}
                  parked={tab === "leads" ? views.parked : []}
                  clients={tab === "clients" ? clients : []}
                  onMove={sales.setStage}
                  onClient={(id) => ui.go(`client:${id}`)}
                />
              )}
              {tab === "markets" && <Markets board={sales.board} />}
              {tab === "agents" && <Agents board={sales.board} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Today ---------- */

function Chip({ gate, label }: { gate: Gate; label: string }) {
  const tone: Record<Gate, string> = {
    ok: "border-[color-mix(in_srgb,#2f7d57_35%,transparent)] bg-[color-mix(in_srgb,#2f7d57_9%,transparent)] text-[#2f7d57] dark:text-[#5cc08d]",
    screen: "border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_9%,transparent)] text-warn",
    held: "border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_9%,transparent)] text-warn",
    no: "border-line text-muted line-through",
  };
  return <span className={`whitespace-nowrap rounded-full border px-2 py-px text-[11.5px] ${tone[gate]}`}>{label}</span>;
}

function Gates({ lead }: { lead: Lead }) {
  const call = callGate(lead);
  const email = writtenGate(lead, "email");
  const dm = writtenGate(lead, "dm");
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      <Chip gate={call} label={call === "ok" ? "Call OK, screened" : call === "screen" ? "Call after TPS check" : lead.tps === "listed" || /do not call|registered/i.test(lead.data.tps_ctps_result) ? "Don't call: on TPS/CTPS" : "Call"} />
      <Chip gate={email} label={email === "held" ? "Email held: name match only" : email === "ok" ? "Email OK" : "Email"} />
      <Chip gate={dm} label={dm === "held" ? "DM held: name match only" : dm === "ok" ? "DM OK" : "DM"} />
    </span>
  );
}

type Sales = ReturnType<typeof useSales>;

function CallsCard({ picks, sales, block }: { picks: CallPick[]; sales: Sales; block: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? picks : picks.slice(0, 5);
  const openId = open ?? picks[0]?.lead.id ?? null;
  return (
    <section className={`${card} min-w-0`}>
      <h2 className={cardTitle}>
        <span className="text-ink-2">{block ? "Calls this block" : "Next calls"}</span>
        {picks.length > 5 && (
          <button onClick={() => setAll(!all)} className="text-[13px] font-medium text-accent hover:underline">
            {all ? "Show 5" : `Show all ${picks.length}`}
          </button>
        )}
      </h2>
      {picks.length === 0 && <p className="py-1 text-[13px] text-muted">Nobody to call right now. Every callable lead has been called or is waiting on a TPS check.</p>}
      <ul>
        {shown.map((p) => (
          <CallRow key={p.lead.id} pick={p} open={openId === p.lead.id} onToggle={() => setOpen(openId === p.lead.id ? "" : p.lead.id)} sales={sales} onDone={() => setOpen(null)} />
        ))}
      </ul>
      {!block && <p className="pt-2 text-[12.5px] text-muted">Put a block called &quot;Calls&quot; in the Travinyx space and the leads whose best time fits it come first.</p>}
    </section>
  );
}

function CallRow({ pick, open, onToggle, sales, onDone }: { pick: CallPick; open: boolean; onToggle: () => void; sales: Sales; onDone: () => void }) {
  const l = pick.lead;
  const [note, setNote] = useState("");
  const [backOn, setBackOn] = useState<string | null>(null);
  const gate = callGate(l);
  const log = (outcome: string, nextDate: string | null = null) => {
    sales.logIt(l.id, outcome, { note, nextDate });
    setNote("");
    setBackOn(null);
    onDone();
  };
  const when = pick.callBack ? "Call back" : pick.fits === false ? "Not now" : pick.fits ? "Now" : "Any time";
  return (
    <li className="border-t border-line first:border-t-0">
      <button onClick={onToggle} className="flex w-full items-start gap-3 py-2.5 text-left" aria-expanded={open}>
        <span className="w-[86px] shrink-0 pt-px text-[12.5px] text-muted">
          <span className={pick.callBack || pick.fits ? "font-medium text-ink-2" : ""}>{when}</span>
          {l.data.call_window && <span className="mt-0.5 block text-[11.5px] leading-snug">{l.data.call_window.replace(/^week \d,?\s*/i, "")}</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-medium text-ink">{l.data.name}</span>
          <span className="block text-[12.5px] text-muted">
            {[l.data.sub, l.data.area].filter(Boolean).join(", ")}
          </span>
          <Gates lead={l} />
        </span>
        <Icon name={open ? "down" : "right"} size={14} className="mt-1 shrink-0 text-muted" />
      </button>
      {open && (
        <div className="mb-3.5 rounded-[var(--radius-md)] bg-sunken px-3.5 py-3 md:ml-[98px]">
          {l.data.problem && <Field label="What you saw">{l.data.problem}</Field>}
          {l.data.call_ask_for && <Field label="Ask for">{l.data.call_ask_for}</Field>}
          {l.data.call_opener && <Field label="Say">{l.data.call_opener}</Field>}
          {l.data.call_question && (
            <Field label="Your one question">
              <span className="text-[14px] font-medium text-ink">{l.data.call_question}</span>
            </Field>
          )}
          {gate === "screen" ? (
            <div className="mt-2 rounded-[var(--radius-md)] border border-[color-mix(in_srgb,var(--warn)_40%,transparent)] px-3 py-2.5">
              <p className="text-[12.5px] text-ink-2">
                Check {l.data.phone} against TPS and CTPS before calling.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className={btn} onClick={() => sales.setTps(l.id, "clear")}>
                  Not on either list
                </button>
                <button className={btn} onClick={() => sales.setTps(l.id, "listed")}>
                  On TPS or CTPS
                </button>
              </div>
            </div>
          ) : (
            <>
              <a href={`tel:${l.data.phone.replace(/[^\d+]/g, "")}`} className="mt-1 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-accent hover:underline">
                <Icon name="phone" size={14} /> {l.data.phone}
              </a>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(["no answer", "voicemail", "gatekeeper"] as const).map((o) => (
                  <button key={o} className={btn} onClick={() => log(o)}>
                    {o[0].toUpperCase() + o.slice(1)}
                  </button>
                ))}
                <button className={btnPri} onClick={() => log("talked")}>
                  Talked
                </button>
                <button className={btn} onClick={() => log("not interested")}>
                  Not interested
                </button>
                <button className={btn} onClick={() => setBackOn(backOn ? null : "")}>
                  Call back on...
                </button>
              </div>
              {backOn !== null && (
                <div className="mt-2 flex items-center gap-2">
                  <input type="date" value={backOn} onChange={(e) => setBackOn(e.target.value)} className="rounded-[var(--radius-md)] border border-line bg-surface px-2 py-1 text-[13px]" />
                  <button className={btnPri} disabled={!backOn} onClick={() => log("call back", backOn)}>
                    Save
                  </button>
                </div>
              )}
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="What they said, in their words..."
                className="mt-2.5 w-full resize-y rounded-[var(--radius-md)] border border-line bg-surface px-2.5 py-2 text-[13px] outline-none focus:border-accent"
              />
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-2">
      <span className="block text-[11.5px] text-muted">{label}</span>
      <span className="block text-[13px] text-ink-2">{children}</span>
    </div>
  );
}

function WaitingCard({ items, onTask }: { items: Board["waiting"]; onTask: (title: string) => void }) {
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        <span className="text-ink-2">Waiting on you</span>
      </h2>
      {items.length === 0 && <p className="py-1 text-[13px] text-muted">Nothing. Run the sales sync on the laptop if this looks wrong.</p>}
      <div className="flex flex-col gap-2">
        {items.map((w) => (
          <div key={w.id} className="rounded-[var(--radius-md)] border-l-[3px] bg-sunken px-3 py-2.5" style={{ borderColor: w.tone === "go" ? "var(--accent)" : "var(--warn)" }}>
            <h3 className="text-[13.5px] font-semibold">{w.title}</h3>
            <p className="mb-2 mt-0.5 text-[12.5px] text-muted">{w.detail}</p>
            <button className={btn} onClick={() => onTask(w.title)}>
              Make it a task
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function FollowupsCard({ items, today, onLog }: { items: ReturnType<typeof followupsDue>; today: string; onLog: (leadId: string, outcome: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        <span className="text-ink-2">Follow-ups due</span>
      </h2>
      {items.length === 0 && <p className="py-1 text-[13px] text-muted">None due.</p>}
      <ul>
        {items.map((f) => {
          const late = daysLate(f.due, today);
          return (
            <li key={f.lead_id} className="border-t border-line first:border-t-0">
              <button onClick={() => setOpen(open === f.lead_id ? null : f.lead_id)} className="flex w-full items-start gap-3 py-2.5 text-left">
                <span className={`w-[96px] shrink-0 pt-px text-[12.5px] ${late > 0 ? "text-danger" : "text-muted"}`}>{late > 0 ? `${late} day${late === 1 ? "" : "s"} late` : "Today"}</span>
                <span className="min-w-0 flex-1 text-[13.5px]">
                  {f.name}
                  <span className="block text-[12.5px] text-muted">{f.what}</span>
                </span>
              </button>
              {open === f.lead_id && (
                <div className="mb-2.5 flex flex-wrap gap-1.5 md:ml-[108px]">
                  <button className={btnPri} onClick={() => onLog(f.lead_id, "sent")}>
                    Sent it
                  </button>
                  <button className={btn} onClick={() => onLog(f.lead_id, "skipped")}>
                    Skip this one
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- Pipeline ---------- */

function StageView({
  stage,
  leads,
  parked,
  clients,
  onMove,
  onClient,
}: {
  stage: (typeof STAGE_TABS)[number];
  leads: Lead[];
  parked: Lead[];
  clients: { id: string; business: string; name: string }[];
  onMove: (id: string, s: Stage) => void;
  onClient: (id: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [showParked, setShowParked] = useState(false);
  const cut = all ? Infinity : 24;
  const shown = leads.slice(0, cut);
  const pick = (id: string) => setPicked(picked === id ? null : id);
  const grid = "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";

  return (
    <>
      <p className="mb-3.5 text-[13.5px] text-ink-2">{stage.about} Tap a lead to move it to another stage.</p>
      <div className={grid}>
        {clients.map((c) => (
          <button key={c.id} onClick={() => onClient(c.id)} className="rounded-[var(--radius-md)] border border-line bg-surface px-3 py-2.5 text-left text-[13px] hover:border-accent">
            <span className="block font-medium">{c.business || c.name}</span>
            <span className="block text-[12px] text-muted">Client. Opens their page</span>
          </button>
        ))}
        {shown.map((l) => (
          <LeadCard key={l.id} lead={l} picked={picked === l.id} onPick={() => pick(l.id)} onMove={onMove} gates={stage.id === "ready" || stage.id === "leads"} />
        ))}
      </div>
      {leads.length + clients.length === 0 && <p className="px-1 py-1.5 text-[13px] text-muted">{stage.empty}</p>}
      {leads.length > cut && (
        <button onClick={() => setAll(true)} className="mt-2 px-1 py-1 text-[12.5px] font-medium text-accent hover:underline">
          +{leads.length - cut} more
        </button>
      )}
      {parked.length > 0 && (
        <div className="mt-6">
          <button onClick={() => setShowParked(!showParked)} className="text-[12.5px] font-medium text-muted hover:text-ink">
            {showParked ? "Hide" : "Show"} {parked.length} parked (not a fit, dropped market or said no)
          </button>
          {showParked && (
            <div className={`${grid} mt-2`}>
              {groupLost(parked).map((g) =>
                g.many ? (
                  <div key={g.key} className="rounded-[var(--radius-md)] border border-line bg-surface px-3 py-2.5 text-[13px] opacity-70">
                    <span className="block font-medium">{g.key}</span>
                    <span className="block text-[12px] text-muted">
                      {g.leads.length} leads. {g.reason}
                    </span>
                  </div>
                ) : (
                  g.leads.map((l) => <LeadCard key={l.id} lead={l} dim picked={picked === l.id} onPick={() => pick(l.id)} onMove={onMove} />)
                ),
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function groupLost(leads: Lead[]) {
  const map = new Map<string, Lead[]>();
  for (const l of leads) {
    const key = l.data.lost_reason ? l.data.group : l.id;
    map.set(key, [...(map.get(key) ?? []), l]);
  }
  return [...map.entries()].map(([key, ls]) => ({ key, leads: ls, many: ls.length > 3, reason: ls[0].data.lost_reason ?? "" }));
}

function LeadCard({ lead, dim, picked, onPick, onMove, gates }: { lead: Lead; dim?: boolean; picked: boolean; onPick: () => void; onMove: (id: string, s: Stage) => void; gates?: boolean }) {
  return (
    <div className={`self-start rounded-[var(--radius-md)] border bg-surface text-[13px] ${picked ? "border-accent" : "border-line"} ${dim ? "opacity-70" : ""}`}>
      <button onClick={onPick} className="block w-full px-3 py-2.5 text-left">
        <span className="block font-medium">{lead.data.name}</span>
        <span className="block text-[12px] text-muted">{(lead.stage === "lost" && lead.data.lost_reason) || [lead.data.sub || lead.data.group, lead.data.area.split(",")[0]].filter(Boolean).join(", ")}</span>
        {lead.stage === "proposal" && <span className="mt-1 block text-[12px] font-medium text-accent">Quote sent</span>}
        {gates && lead.data.phone && <span className="mt-1 block text-[12px] tabular-nums text-ink-2">{lead.data.phone}</span>}
        {gates && <Gates lead={lead} />}
      </button>
      {picked && (
        <div className="flex flex-wrap gap-1 border-t border-line px-2 py-2">
          {STAGES.filter((s) => s.id !== lead.stage).map((s) => (
            <button key={s.id} onClick={() => onMove(lead.id, s.id)} className="rounded-full border border-line px-2 py-px text-[11.5px] text-ink-2 hover:border-accent hover:text-accent">
              {s.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Markets and agents ---------- */

const verdictTone = (v: string) => (/^go/i.test(v) ? "text-[#2f7d57] dark:text-[#5cc08d] font-medium" : /maybe/i.test(v) ? "text-warn font-medium" : /kill|dropped/i.test(v) ? "text-danger font-medium" : "text-muted");

function Markets({ board }: { board: Board | null }) {
  const rows = board?.markets ?? [];
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        <span className="text-ink-2">Which industries to go after</span>
        <span className="hidden md:inline">Pass bar: pain, gap, reach, first job, momentum</span>
      </h2>
      {rows.length === 0 && <p className="text-[13px] text-muted">Nothing yet. The laptop&apos;s sales sync fills this in.</p>}
      <div className="thin-scroll overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-[13.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="px-2.5 pb-2 font-medium">Industry and segment</th>
              <th className="px-2.5 pb-2 font-medium">UK</th>
              <th className="px-2.5 pb-2 font-medium">Ireland</th>
              <th className="px-2.5 pb-2 font-medium">Pass bar UK</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.name} className="border-b border-line last:border-b-0 align-top">
                <td className="px-2.5 py-2.5">
                  {m.name}
                  <span className="block text-[12.5px] text-muted">{m.segment ? `Segment: ${m.segment}` : m.note}</span>
                  {m.file && <span className="block text-[12px] text-muted">{m.file}</span>}
                </td>
                <td className={`px-2.5 py-2.5 ${verdictTone(m.uk)}`}>{m.uk}</td>
                <td className={`px-2.5 py-2.5 ${verdictTone(m.ie)}`}>{m.ie}</td>
                <td className="px-2.5 py-2.5">
                  {m.pass_uk ? (
                    <span className="inline-flex gap-[3px]">
                      {[...m.pass_uk].map((c, i) => (
                        <i
                          key={i}
                          title={c === "p" ? "pass" : c === "u" ? "unknown" : c === "f" ? "fail" : "not tested"}
                          className={`flex h-4 w-4 items-center justify-center rounded-[4px] text-[10px] not-italic ${
                            c === "p" ? "bg-[color-mix(in_srgb,#2f7d57_16%,transparent)] text-[#2f7d57]" : c === "u" ? "bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] text-warn" : c === "f" ? "bg-[color-mix(in_srgb,var(--danger)_16%,transparent)] text-danger" : "bg-sunken text-muted"
                          }`}
                        >
                          {i + 1}
                        </i>
                      ))}
                    </span>
                  ) : (
                    <span className="text-[12.5px] text-muted">{m.note && /dropped/i.test(m.uk) ? "" : "Not tested"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Agents({ board }: { board: Board | null }) {
  const rows = board?.agents ?? [];
  return (
    <section className={card}>
      <h2 className={cardTitle}>
        <span className="text-ink-2">Travinyx agents</span>
        <span className="hidden md:inline">What each one last did, from the files it saved</span>
      </h2>
      {rows.length === 0 && <p className="text-[13px] text-muted">Nothing yet. The laptop&apos;s sales sync fills this in.</p>}
      <div className="thin-scroll overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-[13.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="px-2.5 pb-2 font-medium">Agent</th>
              <th className="px-2.5 pb-2 font-medium">What it does</th>
              <th className="px-2.5 pb-2 font-medium">Last ran</th>
              <th className="px-2.5 pb-2 font-medium">Made</th>
              <th className="px-2.5 pb-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="border-b border-line last:border-b-0 align-top">
                <td className="px-2.5 py-2.5">
                  {a.name}
                  <span className="block text-[12px] text-muted">{a.id}</span>
                </td>
                <td className="px-2.5 py-2.5 text-ink-2">{a.does}</td>
                <td className="whitespace-nowrap px-2.5 py-2.5 text-ink-2">{a.last_ran ?? "Never"}</td>
                <td className="px-2.5 py-2.5 text-ink-2">{a.made}</td>
                <td className="px-2.5 py-2.5">
                  <span className={`whitespace-nowrap rounded-full px-2 py-px text-[12px] font-medium ${a.waiting ? "bg-accent-soft text-accent" : "bg-sunken text-muted"}`}>{a.waiting ?? "Idle"}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
