"use client";

import { useMemo, useRef, useState } from "react";
import { addDays, fmtTime, hm, parseYmd, toDate, todayYmd } from "@/lib/dates";
import { changeJobs, useJobs, type Change } from "@/lib/jobs";
import {
  interviewsDone,
  leftOut,
  listDayFor,
  manualId,
  newestList,
  sentByDay,
  toApply,
  toRegister,
  unanswered,
  working,
  type Agency,
  type BoardData,
  type Job,
  type JobData,
  type JobStatus,
  type Tally,
  type Zone,
} from "@/lib/jobsCore";
import { useAppState } from "@/lib/store";
import { Icon } from "./Icon";
import { useNow, useUI } from "./ui";

type Tab = "apply" | "applied" | "working" | "search";
const TABS: [Tab, string][] = [
  ["apply", "To apply"],
  ["applied", "Applied"],
  ["working", "What's working"],
  ["search", "How I search"],
];

const inGb = (d: string, o: Intl.DateTimeFormatOptions) => parseYmd(d).toLocaleDateString("en-GB", o);
const shortDay = (d: string) => inGb(d, { weekday: "short", day: "numeric", month: "short" });
const longDay = (d: string) => inGb(d, { weekday: "long", day: "numeric", month: "short" });
const date = (d: string) => inGb(d, { day: "numeric", month: "short" });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "Closes 10 Jan. Ask which pay is right." */
const warn = (j: Job) => [j.closes && `Closes ${date(j.closes)}.`, j.check].filter(Boolean).join(" ");
const leftSay = (j: Job) => (j.left ? `from £${j.left.toLocaleString("en-GB")} left a month` : "Ask the pay first");

const asIs = (j: Job): Change => ({ kind: "job", id: j.id, status: j.status, on: j.on, iv: j.iv });

/** What was just done on this tab, so its row can say so and offer Undo until you leave. */
interface Done {
  say: string;
  before: Change[];
}
interface Marks {
  done: Map<string, Done>;
  mark: (key: string, say: string, before: Change[], after: Change[]) => void;
  undo: (key: string) => void;
}

function Undoable({ marks, id, quiet }: { marks: Marks; id: string; quiet?: boolean }) {
  return (
    <div className={`jb-did ${quiet ? "jb-quiet" : ""}`}>
      <span>{marks.done.get(id)?.say}</span>
      <button className="jb-link" onClick={() => marks.undo(id)}>
        Undo
      </button>
    </div>
  );
}

function Acts({ j, main, marks, today }: { j: Job; main?: boolean; marks: Marks; today: string }) {
  return (
    <div className="jb-acts">
      {j.cv && (
        <span className="jb-cv">
          Send your <b>{j.cv}</b> CV
        </span>
      )}
      {j.url && (
        <a className={`jb-b ${main ? "jb-main" : ""}`} href={j.url} target="_blank" rel="noopener noreferrer">
          Open advert
        </a>
      )}
      <button className="jb-b" onClick={() => marks.mark(j.id, `${j.title}, marked as applied`, [asIs(j)], [{ ...asIs(j), status: "Applied", on: today }])}>
        I applied
      </button>
      <button className="jb-b" onClick={() => marks.mark(j.id, `${j.title}, skipped`, [asIs(j)], [{ ...asIs(j), status: "Skipped" }])}>
        Skip
      </button>
    </div>
  );
}

/** One of the top five, open already. */
function First({ j, main, marks, today }: { j: Job; main: boolean; marks: Marks; today: string }) {
  if (marks.done.has(j.id))
    return (
      <div className="jb-row">
        <Undoable marks={marks} id={j.id} quiet={j.status === "Skipped"} />
      </div>
    );
  return (
    <article className="jb-row">
      <div className="jb-head">
        <h3 className="jb-t">{j.title}</h3>
        <div className="jb-p">{j.pay}</div>
        <div className="jb-s">
          {j.co}. {j.place}
        </div>
        <div className="jb-l">{leftSay(j)}</div>
      </div>
      <p className="jb-why">
        {warn(j) && <span className="jb-due">{warn(j)} </span>}
        {j.why}
      </p>
      <Acts j={j} main={main} marks={marks} today={today} />
    </article>
  );
}

/** One line in a list, opened with a tap. */
function Mini({ j, open, onOpen, marks, today }: { j: Job; open: boolean; onOpen: () => void; marks: Marks; today: string }) {
  if (marks.done.has(j.id))
    return (
      <div className="jb-mini">
        <Undoable marks={marks} id={j.id} quiet={j.status === "Skipped"} />
      </div>
    );
  const out = leftOut(j);
  const flag = out ? `Left out: ${out[0].toLowerCase()}${out.slice(1)}` : [j.hold, warn(j)].filter(Boolean).join(" ");
  const facts: [string, string | null | undefined][] = [
    ["Pay", j.payFull],
    ["Where", j.where],
    ["Why", j.why],
    ["Lead with", j.lead],
    ["Gaps", j.gaps],
    ["Apply by", j.how],
  ];
  return (
    <div className="jb-mini">
      <button onClick={onOpen} aria-expanded={open}>
        <span>
          <span className="jb-t">{j.title}</span>
          <span className="jb-s">
            {j.co && `${j.co}. `}
            {j.place}
          </span>
        </span>
        <span className="jb-p">{j.pay}</span>
        <span className={`jb-pill ${j.match === "Strong" ? "jb-good" : ""}`}>{j.match ?? "Not rated"}</span>
        <Icon name="right" size={14} />
      </button>
      {open && (
        <div className="jb-more">
          {flag && <p className="jb-flag jb-flagtop">{flag}</p>}
          <dl className="jb-kv">
            {facts.map(
              ([name, v]) =>
                v && (
                  <div key={name} className="jb-fact">
                    <dt>{name}</dt>
                    <dd>{v}</dd>
                  </div>
                ),
            )}
          </dl>
          <Acts j={j} marks={marks} today={today} />
        </div>
      )}
    </div>
  );
}

/* ---------- To apply ---------- */

/** The next two "Job applications" blocks in the planner, and the list that's ready for each. */
function Slots({ jobs, board, now, onShow }: { jobs: Job[]; board: BoardData | null; now: number; onShow: () => void }) {
  const { tasks } = useAppState();
  const ui = useUI();
  const today = todayYmd(new Date(now));
  const slots = tasks
    .filter((t) => t.status === "todo" && !!t.day && !!t.time && /^job applications/i.test(t.title) && toDate(t.day, t.time).getTime() + t.duration * 60000 > now)
    .sort((a, b) => `${a.day}${a.time}`.localeCompare(`${b.day}${b.time}`))
    .slice(0, 2);
  if (!slots.length) return null;
  const newest = newestList(jobs);

  const ready = (slot: string) => {
    const list = listDayFor(slot);
    const n = jobs.filter((j) => j.status === "To apply" && j.found === list && !leftOut(j)).length;
    if (n)
      return (
        <>
          {plural(n, "job")} ready.{" "}
          {list === newest && (
            <button className="jb-link" onClick={onShow}>
              Show them
            </button>
          )}
        </>
      );
    if (list < today) return "No new list for this one. Work from the top of the page.";
    if (list === slot) return `The new list lands at about ${board?.lands?.sunday ?? "2:40pm"}.`;
    return `The new list lands at about ${board?.lands?.weekday ?? "6pm"} ${list === today ? "today" : `on ${inGb(list, { weekday: "long" })}`}.`;
  };

  return (
    <section className="jb-card jb-slots">
      <h2>Your next slots</h2>
      <ul className="jb-side">
        {slots.map((t) => (
          <li key={t.id}>
            <button className="jb-slot" onClick={() => ui.openEdit(t.id)}>
              {longDay(t.day!)}, {fmtTime(t.time!)}
            </button>
            <p>{ready(t.day!)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Agencies({ agencies, today, marks }: { agencies: Agency[]; today: string; marks: Marks }) {
  // One just answered stays where it was, with Undo, instead of the next name jumping in under your thumb.
  const key = (a: Agency) => `agency:${a.id}`;
  const shown = toRegister(agencies.map((a) => (marks.done.has(key(a)) ? { ...a, status: "" as const } : a)));
  if (!shown.length) return null;
  const since = shown.map((a) => a.listed ?? "9").sort()[0];
  const answer = (a: Agency, status: Agency["status"]) => {
    const was: Change = { kind: "agency", id: a.id, status: a.status, on: a.on, iv: null };
    marks.mark(key(a), `${a.name}, ${status === "registered" ? "registered" : "swapped out"}`, [was], [{ ...was, status, on: status === "registered" ? today : null }]);
  };
  return (
    <section className="jb-card">
      <h2>Agencies to register with</h2>
      {since <= addDays(today, -14) && <p className="jb-say">On this list since {date(since)}.</p>}
      <ul className="jb-side">
        {shown.map((a) => (
          <li key={a.id}>
            {marks.done.has(key(a)) ? (
              <Undoable marks={marks} id={key(a)} quiet={agencies.find((x) => x.id === a.id)?.status === "swap"} />
            ) : (
              <>
                <b>{a.name}</b>
                <p>{a.say}</p>
                <div className="jb-acts">
                  <button className="jb-b" onClick={() => answer(a, "registered")}>
                    Registered
                  </button>
                  <button className="jb-b" onClick={() => answer(a, "swap")}>
                    Swap it
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type Show = "all" | "new" | Zone;

function ToApplyTab({ jobs, agencies, board, now, marks }: { jobs: Job[]; agencies: Agency[]; board: BoardData | null; now: number; marks: Marks }) {
  const today = todayYmd(new Date(now));
  const { done } = marks;
  const [show, setShow] = useState<Show>("all");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [outOpen, setOutOpen] = useState(false);
  const [oldOpen, setOldOpen] = useState(false);
  const rest = useRef<HTMLElement>(null);

  // Grouped as if what was just marked here were still open, so a tap never reshuffles the list.
  const wasOpen = useMemo(() => new Set([...done.values()].flatMap((d) => d.before.map((c) => c.id))), [done]);
  const groups = useMemo(() => toApply(jobs.map((j) => (wasOpen.has(j.id) ? { ...j, status: "To apply" as const } : j)), today), [jobs, wasOpen, today]);
  const real = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const still = (l: Job[]) => l.filter((j) => real.get(j.id)?.status === "To apply");

  const newest = newestList(jobs);
  const within = (j: Job, s: Show) => s === "all" || (s === "new" ? j.found === newest : j.zone === s);
  const filters: { key: Show; label: string; note?: string }[] = [{ key: "all", label: "All" }, { key: "new", label: "Newest list" }, ...(board?.zones ?? [])];
  const shown = groups.rest.filter((j) => within(j, show));
  const max = all ? shown.length : 8;
  const onTop = still(groups.first).filter((j) => j.found === newest).length;
  const note = show === "new" ? onTop > 0 && `${onTop} more from this list ${onTop === 1 ? "is" : "are"} at the top of the page.` : filters.find((z) => z.key === show)?.note;

  const pick = (s: Show) => {
    setShow(s);
    setAll(false);
    setOpen(null);
  };
  const mini = (j: Job) => <Mini key={j.id} j={real.get(j.id) ?? j} open={open === j.id} onOpen={() => setOpen(open === j.id ? null : j.id)} marks={marks} today={today} />;
  const old = still(groups.old);

  return (
    <div className="jb-cols jb-mix">
      <div className="jb-stack">
        <section className="jb-card">
          <h2>Do these first</h2>
          {board && <p className="jb-say">{board.first}</p>}
          <div className="jb-list">
            {groups.first.map((j, i) => (
              <First key={j.id} j={real.get(j.id) ?? j} main={i === 0} marks={marks} today={today} />
            ))}
            {!groups.first.length && <p className="jb-say jb-none">Nothing strong enough right now. The next list may change that.</p>}
          </div>
        </section>

        <section className="jb-card" ref={rest}>
          <h2>Everything else</h2>
          <div className="jb-chips" role="group" aria-label="Show">
            {filters.map((z) => (
              <button key={z.key} aria-pressed={show === z.key} onClick={() => pick(z.key)}>
                {z.label}
                <span>{still(groups.rest).filter((j) => within(j, z.key)).length}</span>
              </button>
            ))}
          </div>
          {note && <p className="jb-say jb-note">{note}</p>}
          <div>{shown.slice(0, max).map(mini)}</div>
          {!shown.length && <p className="jb-say jb-none">Nothing left here.</p>}
          {shown.length > max && (
            <div className="jb-foot">
              <button className="jb-link" onClick={() => setAll(true)}>
                Show {shown.length - max} more
              </button>
            </div>
          )}
        </section>

        {(groups.out.length > 0 || groups.old.length > 0) && (
          <section className="jb-card">
            {groups.out.length > 0 && (
              <>
                <div className="jb-fold">
                  <p>{still(groups.out).length} left out: a poor match, too far, or not your kind of job.</p>
                  <button className="jb-link" onClick={() => setOutOpen(!outOpen)} aria-expanded={outOpen}>
                    {outOpen ? "Hide" : "Show"}
                  </button>
                </div>
                {outOpen && groups.out.map(mini)}
              </>
            )}
            {done.has("old") ? (
              <div className="jb-fold">
                <Undoable marks={marks} id="old" quiet />
              </div>
            ) : (
              groups.old.length > 0 && (
                <>
                  <div className="jb-fold">
                    <p>{old.length} found over three weeks ago, or past their closing date. Many have probably gone.</p>
                    <button className="jb-link" onClick={() => setOldOpen(!oldOpen)} aria-expanded={oldOpen}>
                      {oldOpen ? "Hide" : "Show"}
                    </button>
                    {old.length > 0 && (
                      <button
                        className="jb-link"
                        onClick={() =>
                          marks.mark(
                            "old",
                            `${plural(old.length, "older job")} skipped`,
                            old.map(asIs),
                            old.map((j) => ({ ...asIs(j), status: "Skipped" })),
                          )
                        }
                      >
                        Skip them all
                      </button>
                    )}
                  </div>
                  {oldOpen && groups.old.map(mini)}
                </>
              )
            )}
          </section>
        )}
      </div>

      <aside className="jb-stack">
        <Slots
          jobs={jobs}
          board={board}
          now={now}
          onShow={() => {
            pick("new");
            rest.current?.scrollIntoView({ block: "start" });
          }}
        />
        <Agencies agencies={agencies} today={today} marks={marks} />
      </aside>
    </div>
  );
}

/* ---------- Applied ---------- */

const ROUTE = { agency: "Agency", direct: "Direct", unknown: "Route not recorded" };
const OUTCOMES: JobStatus[] = ["No reply", "Rejected", "Interview"];

function SentRow({ j }: { j: Job }) {
  const set = (status: JobStatus, iv: string | null = j.iv) => changeJobs([{ ...asIs(j), status, iv }]);
  const tone = j.status === "Interview" || j.status === "Offer" ? "jb-good" : j.status === "Rejected" ? "jb-no" : "";
  return (
    <div className="jb-sent">
      <div>
        <div className="jb-t">{j.title}</div>
        <div className="jb-s">
          {j.co || "Company not given"}. {ROUTE[j.route]}
          {j.cv && `, ${j.cv} CV`}
        </div>
      </div>
      {j.status === "Applied" ? (
        <div className="jb-out">
          {OUTCOMES.map((o) => (
            <button key={o} onClick={() => set(o, o === "Interview" ? (j.iv ?? "yes") : j.iv)}>
              {o}
            </button>
          ))}
        </div>
      ) : (
        <div className="jb-res">
          {j.status === "Interview" && (
            <label className="jb-when">
              When?
              <input type="date" aria-label={`Interview date, ${j.title}`} value={j.iv && j.iv !== "yes" ? j.iv : ""} onChange={(e) => set("Interview", e.target.value || "yes")} />
            </label>
          )}
          <span className={`jb-pill ${tone}`}>{j.iv && j.status !== "Interview" ? `Interview, then ${j.status.toLowerCase()}` : j.status}</span>
          {/* One step back: an outcome returns to the interview it followed, an interview returns to Applied. */}
          <button className="jb-link" aria-label={`Change ${j.title}`} onClick={() => (j.iv && j.status !== "Interview" ? set("Interview") : set("Applied", null))}>
            Change
          </button>
        </div>
      )}
    </div>
  );
}

function AppliedTab({ jobs, today, marks }: { jobs: Job[]; today: string; marks: Marks }) {
  const [full, setFull] = useState<string[]>([]);
  const [text, setText] = useState("");
  const days = useMemo(() => sentByDay(jobs), [jobs]);
  const silent = unanswered(jobs, today);
  const asked = interviewsDone(jobs, today);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const [title, ...rest] = text.split(",").map((s) => s.trim());
    if (!title) return;
    const co = rest.join(", ");
    const data: JobData = { found: today, title, co, place: "", pay: "Pay not shown", zone: "ask", route: "unknown" };
    const had = jobs.find((j) => j.id === manualId(co, title));
    const after: Change = { kind: "job", id: manualId(co, title), status: "Applied", on: today, iv: null, data };
    marks.mark("added", `${title} added`, [had ? asIs(had) : { ...after, gone: true }], [after]);
    setText("");
  };

  return (
    <div className="jb-cols jb-sidefirst">
      <section className="jb-card">
        <h2>{days.reduce((n, [, l]) => n + l.length, 0)} sent</h2>
        <p className="jb-say">Tap what happened. Your tracker gets it too.</p>
        <div className="jb-list">
          {days.map(([d, l]) => {
            const n = full.includes(d) ? l.length : 6;
            return (
              <div key={d || "none"}>
                <h3 className="jb-date">
                  {d ? shortDay(d) : "No date recorded"}
                  {l.length > 1 && <span>{l.length} sent</span>}
                </h3>
                {l.slice(0, n).map((j) => (
                  <SentRow key={j.id} j={j} />
                ))}
                {l.length > n && (
                  <div className="jb-foot">
                    <button className="jb-link" onClick={() => setFull([...full, d])}>
                      Show {l.length - n} more from that day
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <aside className="jb-stack">
        {(asked.length > 0 || silent.length > 0 || marks.done.has("silent")) && (
          <section className="jb-card">
            <h2>Waiting on you</h2>
            <ul className="jb-side">
              {asked.map((j) => (
                <li key={j.id}>
                  <b>{j.co || j.title}: what happened?</b>
                  <p>You interviewed on {date(j.iv!)}.</p>
                  <div className="jb-acts">
                    {(
                      [
                        ["Offer", "Offer"],
                        ["Rejected", "Turned down"],
                        ["No reply", "Never heard"],
                      ] as [JobStatus, string][]
                    ).map(([status, label]) => (
                      <button key={status} className="jb-b" onClick={() => changeJobs([{ ...asIs(j), status }])}>
                        {label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
              {marks.done.has("silent") ? (
                <li>
                  <Undoable marks={marks} id="silent" quiet />
                </li>
              ) : (
                silent.length > 0 && (
                  <li>
                    <b>{silent.length} with no answer after four weeks</b>
                    <p>Check your Outlook first. Replies may have gone there.</p>
                    <div className="jb-acts">
                      <button
                        className="jb-b"
                        onClick={() =>
                          marks.mark(
                            "silent",
                            `${silent.length} marked no reply`,
                            silent.map(asIs),
                            silent.map((j) => ({ ...asIs(j), status: "No reply" })),
                          )
                        }
                      >
                        Mark {silent.length === 1 ? "it" : "them all"} no reply
                      </button>
                    </div>
                  </li>
                )
              )}
            </ul>
          </section>
        )}
        <section className="jb-card">
          <h2>Applied somewhere else?</h2>
          <p className="jb-say">Add it, so nothing is missing from the numbers.</p>
          <form onSubmit={add}>
            <input className="jb-in2" value={text} onChange={(e) => setText(e.target.value)} aria-label="Job title, company" placeholder="Job title, company" autoComplete="off" required />
            <div className="jb-acts">
              <button className="jb-b">Add it</button>
            </div>
          </form>
          {marks.done.has("added") && (
            <div className="jb-added">
              <Undoable marks={marks} id="added" />
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}

/* ---------- What's working ---------- */

function Table({ title, say, rows }: { title: string; say?: string; rows: Tally[] }) {
  return (
    <section className="jb-card">
      <h2>{title}</h2>
      {say && <p className="jb-say">{say}</p>}
      <table className="jb-table">
        <thead>
          <tr>
            <th scope="col" aria-label={title} />
            <th scope="col">Sent</th>
            <th scope="col">Interviews</th>
            <th scope="col">Rejected</th>
            <th scope="col">No answer</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.sent}</td>
              <td className={r.interviews ? "jb-hit" : "jb-zero"}>{r.interviews}</td>
              <td className={r.rejected ? "" : "jb-zero"}>{r.rejected}</td>
              <td className={r.silent ? "" : "jb-zero"}>{r.silent}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function WorkingTab({ jobs }: { jobs: Job[] }) {
  const w = useMemo(() => working(jobs), [jobs]);
  const analyst = w.cv.find((c) => c.name === "Data Analyst")?.sent ?? 0;
  return (
    <>
      <p className="jb-lead">{w.lead}</p>
      {w.sent > 0 && (
        <>
          <p className="jb-leadp">
            {w.known < w.sent * 0.8 && "Too early to be sure: "}
            {w.known} of {w.sent} have an outcome written down.
          </p>
          <div className="jb-two">
            <div className="jb-stack">
              <Table title="Agency or direct" rows={w.route} />
              <Table title="All at once, or a few at a time" rows={w.batch} />
            </div>
            <Table title="Which CV" say={`${analyst} of ${w.sent} went out on your Data Analyst CV.`} rows={w.cv} />
          </div>
        </>
      )}
    </>
  );
}

/* ---------- How I search ---------- */

function SearchTab({ board }: { board: BoardData }) {
  return (
    <div className="jb-two">
      <section className="jb-card jb-rules">
        <h2>The rules now</h2>
        <dl className="jb-kv">
          {board.rules.map(([name, text]) => (
            <div key={name} className="jb-fact">
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        {board.flag && <p className="jb-flag">{board.flag}</p>}
      </section>
      <section className="jb-card">
        <h2>How it got here</h2>
        <ol className="jb-time">
          {board.history.map((h) => (
            <li key={h.when}>
              <time>{h.when}</time>
              <h3>{h.title}</h3>
              <p>{h.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/**
 * The jobs to apply for, what was sent, what has worked and how the search runs. Filled from the Job tracker on the
 * laptop, which takes every tap here back into the spreadsheet (C:/dev/job-search/cv/planner_sync.py).
 */
export function JobsView({ onMenu }: { onMenu: () => void }) {
  const { jobs, agencies, board, status, waiting } = useJobs();
  const now = useNow();
  const [tab, setTab] = useState<Tab>("apply");
  const [done, setDone] = useState<Map<string, Done>>(new Map());
  const page = useRef<HTMLDivElement>(null);

  const marks: Marks = {
    done,
    mark: (key, say, before, after) => {
      setDone(new Map(done).set(key, { say, before }));
      changeJobs(after);
    },
    undo: (key) => {
      changeJobs(done.get(key)?.before ?? []);
      setDone(new Map([...done].filter(([k]) => k !== key)));
    },
  };
  const go = (t: Tab) => {
    setTab(t);
    setDone(new Map());
    page.current?.scrollTo({ top: 0 });
  };
  const synced = board ? new Date(board.synced) : null;

  return (
    <div className="jb-page" ref={page}>
      <div className="jb-in">
        <header className="jb-top">
          <h1>Jobs</h1>
          <button className="jb-menu" onClick={onMenu} aria-label="Menu">
            <Icon name="menu" size={20} />
          </button>
          <div className="jb-tabs" role="tablist" aria-label="Jobs">
            {TABS.map(([k, name]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)}>
                {name}
              </button>
            ))}
          </div>
        </header>
        {status === "offline" && <p className="jb-say jb-offline">Can&apos;t reach the cloud. Your taps are kept on this device and go up when it&apos;s back.</p>}
        {!jobs.length && status !== "loading" && <p className="jb-say">Nothing here yet. It fills in when the laptop next syncs the Job tracker.</p>}
        {jobs.length > 0 && (
          <>
            {tab === "apply" && <ToApplyTab jobs={jobs} agencies={agencies} board={board} now={now} marks={marks} />}
            {tab === "applied" && <AppliedTab jobs={jobs} today={todayYmd(new Date(now))} marks={marks} />}
            {tab === "working" && <WorkingTab jobs={jobs} />}
            {tab === "search" && board && <SearchTab board={board} />}
            {synced && (
              <p className="jb-sync">
                Matched with your Job tracker {shortDay(todayYmd(synced))}, {fmtTime(hm(synced))}.
                {waiting > 0 && ` ${plural(waiting, "change")} made here ${waiting === 1 ? "goes" : "go"} into it with the next job list.`}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
