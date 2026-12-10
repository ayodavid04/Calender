"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { answerNo, answerYes, chasePerson, moveLater, toggleDone, useAppState } from "@/lib/store";
import { waitingGroups } from "@/lib/waiting";
import { fmtDay, fmtDuration, fmtTime, hm, todayYmd } from "@/lib/dates";
import { blocksOn, comingUp, freeGaps, gapCandidates, isBig, overdueSplit, priorityBoxes, splitDay, type Block, type Coming } from "@/lib/home";
import { type Box } from "@/lib/matrix";
import { challengeFor } from "@/server/widget";
import { nextUp, projectColor, projectTasks, sortProjects } from "@/lib/projects";
import type { Task } from "@/lib/types";
import { startFocus } from "./Focus";
import { useFitCount, useWide } from "./fit";
import { TravinyxCard } from "./Travinyx";
import { Icon } from "./Icon";
import { outlineButton, primaryButton } from "./Sheet";
import { INBOX_COLOR, useNow, usePref, useUI } from "./ui";

const MIN = 60000;

/** "in 55 min", "in 2h 25m". */
function inTime(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN));
  return m < 1 ? "now" : `in ${fmtDuration(m)}`;
}

const clock = (ms: number) => fmtTime(hm(new Date(ms)));

const card = "rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5 md:px-5 md:py-4";
/** How far ahead Home looks. */
const WINDOW_HOURS = 4;
/** Always show at least this many things coming, however far off. */
const MIN_NEXT = 4;

const cardTitle = "mb-2.5 flex items-center justify-between gap-2 text-[13px] font-medium text-muted";

/** The first screen: what's on now, the rest of today, a free gap to use, and what's coming. */
export function HomeView() {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const colorOf = (t: Task) => state.lists.find((l) => l.id === t.listId)?.color ?? INBOX_COLOR;
  const listName = (t: Task) => state.lists.find((l) => l.id === t.listId)?.name;

  const blocks = useMemo(() => blocksOn(state, today), [state, today]);
  const { earlier, current, rest } = splitDay(blocks, now);
  const gaps = freeGaps(blocks, now);
  const untimed = state.tasks.filter((t) => t.status === "todo" && !t.waiting && t.day === today && !t.time);
  const coming = useMemo(() => comingUp(state, today), [state, today]);
  const overdue = useMemo(() => overdueSplit(state, today), [state, today]);
  const projects = sortProjects(state.projects ?? [])
    .filter((p) => p.status === "active" || p.status === "planning")
    .map((p) => ({ p, next: nextUp(projectTasks(state, p.id)) }))
    .filter((x) => x.next);
  const clients = new Map((state.clients ?? []).map((c) => [c.id, c]));

  const [showEarlier, setShowEarlier] = useState(false);
  const title = new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  // One plain sentence: what's on, the next free time, the nearest countdown.
  const firstGap = gaps.find((g) => g.start > now + MIN);
  const countdown = coming.find((c) => c.kind === "countdown");
  const daysTo = (d: string) => Math.round((new Date(`${d}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400000);
  const lede =
    [
      current
        ? `${current.task.title} till ${clock(current.end)}${rest[0] ? `, then ${rest[0].task.title}` : ""}.`
        : rest[0]
          ? `Free until ${clock(rest[0].start)}, then ${rest[0].task.title}.`
          : "Nothing else on today.",
      firstGap ? `Free ${clock(firstGap.start)} to ${clock(firstGap.end)}.` : "",
      countdown ? `${countdown.title} in ${daysTo(countdown.day)} day${daysTo(countdown.day) === 1 ? "" : "s"}.` : "",
    ]
      .filter(Boolean)
      .join(" ") + " ";

  // The timeline: blocks still to come with the free gaps between them.
  const timeline: ({ type: "block"; b: Block } | { type: "gap"; start: number; end: number })[] = [
    ...rest.map((b) => ({ type: "block" as const, b })),
    ...gaps.filter((g) => g.start > now + MIN || !current).map((g) => ({ type: "gap" as const, start: g.start, end: g.end })),
  ].sort((a, b) => (a.type === "block" ? a.b.start : a.start) - (b.type === "block" ? b.b.start : b.start));
  // What's coming next: everything in the next few hours, and always at least the next few things, even if
  // they're later (asleep till 8? it shows the morning). Late at night it runs on into tomorrow. Never the whole day.
  const horizon = now + WINDOW_HOURS * 60 * MIN;
  const tomorrowDay = todayYmd(new Date(now + 86400000));
  const tomorrow = useMemo(() => blocksOn(state, tomorrowDay), [state, tomorrowDay]);
  const ahead = [...timeline, ...tomorrow.map((b) => ({ type: "block" as const, b }))];
  let lastIdx = -1;
  let blocksSeen = 0;
  ahead.forEach((item, i) => {
    if (item.type === "block") blocksSeen++;
    if ((item.type === "block" ? item.b.start : item.start) < horizon || (item.type === "block" && blocksSeen <= MIN_NEXT)) lastIdx = i;
  });
  // On a laptop the card fills the space between Now and Priorities: as many as fit, none cut in half.
  const wide = useWide();
  const [showAll, setShowAll] = usePref<boolean>("homeRestOfDay", true);
  // Laptop: folded, the card shows as many whole rows as fit (no scrolling); opened, the rest of today scrolls.
  const shown = wide ? ahead.slice(0, 40) : ahead.slice(0, lastIdx + 1);
  const listBox = useRef<HTMLDivElement>(null);
  const before = showEarlier ? earlier.length : 0;
  const fits = useFitCount(listBox, wide && !showAll, shown.length + before);
  const hiddenCount = wide && !showAll ? Math.max(0, shown.length + before - fits) : 0;
  const comingBox = useRef<HTMLUListElement>(null);
  const comingFits = useFitCount(comingBox, wide, coming.length, "li");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mx-auto w-full max-w-[1480px] px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pb-5 md:pt-6">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display min-w-0 truncate text-[22px] font-semibold leading-none md:text-[26px]">{title}</h1>
          <LiveClock className="font-display text-[22px] font-semibold leading-none tabular-nums text-muted md:text-[26px]" />
        </div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">
          {lede}
          {overdue.matters.length > 0 ? (
            <button onClick={() => ui.go("overdue")} className="font-medium text-accent hover:underline">
              {overdue.matters.length} overdue still matter{overdue.matters.length === 1 ? "s" : ""}
            </button>
          ) : (
            overdue.old.length > 0 && (
              <button onClick={() => ui.go("overdue")} className="font-medium text-accent hover:underline">
                {overdue.old.length} old blocks to clear
              </button>
            )
          )}
        </p>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-8 md:pb-10 lg:flex lg:flex-col lg:overflow-hidden lg:pb-6">
        <div className="mx-auto grid w-full max-w-[1480px] grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(400px,0.8fr)]">
          {/* Phone: one column in the order Now, gap, rest of today, coming up, priorities, next steps. */}
          <div className="contents lg:flex lg:min-h-0 lg:min-w-0 lg:flex-col lg:gap-4">
            <div className="order-1 min-w-0">
              <NowCard current={current} next={rest[0]} now={now} listName={listName} />
            </div>

            <section className={`${card} order-3 lg:flex lg:min-h-[180px] lg:flex-1 lg:flex-col lg:overflow-hidden`}>
              <h2 className={cardTitle}>
                Coming up next
                {wide && (showAll || hiddenCount > 0) && (
                  <button onClick={() => setShowAll(!showAll)} className="flex items-center gap-1 text-[12px] font-medium text-muted hover:text-ink">
                    <Icon name={showAll ? "down" : "right"} size={11} />
                    {showAll ? "Hide the rest of today" : `Rest of today (${hiddenCount})`}
                  </button>
                )}
              </h2>
              {earlier.length > 0 && (
                <button onClick={() => setShowEarlier(!showEarlier)} className="mb-2 flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
                  <Icon name={showEarlier ? "down" : "right"} size={12} />
                  Earlier: {earlier.length} block{earlier.length === 1 ? "" : "s"}
                </button>
              )}
              <div ref={listBox} className={`thin-scroll -mr-2 pr-2 lg:min-h-0 lg:flex-1 ${showAll ? "lg:overflow-y-auto" : "lg:overflow-hidden"}`}>
              <ol className="relative pl-[76px] before:absolute before:bottom-2 before:left-[61px] before:top-2 before:w-[2px] before:bg-line">
                {showEarlier &&
                  earlier.map((b) => (
                    <TimelineRow key={b.task.id} time={b.start} small faded done={b.task.status === "done"} color={colorOf(b.task)} onClick={() => ui.openEdit(b.task.id)}>
                      {b.task.title}
                    </TimelineRow>
                  ))}
                {shown.length === 0 && !showEarlier && <li className="py-1 text-[13px] text-muted">Nothing planned yet.</li>}
                {shown.map((item, i) =>
                  item.type === "gap" ? (
                    <li key={`gap-${item.start}`} className={`relative py-[5px] ${i + before >= fits ? "invisible" : ""}`}>
                      <span className="absolute left-[-76px] top-[11px] w-[44px] text-right text-[12.5px] tabular-nums text-muted">{clock(item.start)}</span>
                      <span className="absolute left-[-20px] top-[12px] h-[10px] w-[10px] rounded-full border-2 border-accent bg-surface" />
                      <span className="block rounded-[var(--radius-md)] border border-dashed border-accent bg-accent-soft px-2.5 py-1.5 text-[12.5px] font-medium text-accent">
                        Free until {clock(item.end)}
                      </span>
                    </li>
                  ) : (
                    <TimelineRow
                      key={item.b.task.id}
                      hidden={i + before >= fits}
                      time={item.b.start}
                      small={!isBig(item.b.task)}
                      color={colorOf(item.b.task)}
                      sub={item.b.task.day !== today ? `Tomorrow${isBig(item.b.task) ? `, ${fmtDuration(item.b.task.duration)}` : ""}` : isBig(item.b.task) ? `${fmtDuration(item.b.task.duration)}, ${inTime(item.b.start - now)}` : undefined}
                      onClick={() => ui.openEdit(item.b.task.id)}
                    >
                      {item.b.task.title}
                    </TimelineRow>
                  ),
                )}
              </ol>
              </div>
              {untimed.length > 0 && (
                <div className="mt-3 shrink-0 border-t border-line pt-2.5">
                  <p className="mb-1 text-[12px] text-muted">Also today, no time set</p>
                  {untimed.map((t) => (
                    <button key={t.id} onClick={() => ui.openEdit(t.id)} className="flex w-full items-center gap-2 py-1 text-left text-[13px] text-ink-2 hover:text-ink">
                      <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: colorOf(t) }} />
                      <span className="break-words">{t.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <div className="order-5 min-w-0">
              <PrioritiesCard today={today} />
            </div>
          </div>

          <div className="contents lg:flex lg:min-h-0 lg:min-w-0 lg:flex-col lg:gap-4 lg:overflow-hidden">
            <div className="order-2 min-w-0 shrink-0 empty:hidden">
              <GapCard gap={gaps[0]} candidates={gapCandidates(state, today, now, projects.map((x) => x.next!), overdue.matters)} today={today} now={now} />
            </div>

            {coming.length > 0 && (
              <section className={`${card} order-4 lg:flex lg:min-h-[110px] lg:flex-1 lg:flex-col lg:overflow-hidden`}>
                <h2 className={cardTitle}>Coming up</h2>
                <ul ref={comingBox} className="lg:min-h-0 lg:flex-1 lg:overflow-hidden">
                  {coming.slice(0, 8).map((c, i) => (
                    <ComingRow key={c.key} c={c} today={today} hidden={i >= comingFits} onClick={() => (c.taskId ? ui.openEdit(c.taskId) : c.projectId && ui.go(`project:${c.projectId}`))} />
                  ))}
                </ul>
              </section>
            )}

            {projects.length > 0 && (
              <section className={`${card} order-6 shrink-0`}>
                <h2 className={cardTitle}>Next step on each project</h2>
                <ul>
                  {projects.map(({ p, next }) => (
                    <li key={p.id} className="border-t border-line first:border-t-0">
                      <button onClick={() => ui.go(`project:${p.id}`)} className="flex w-full items-start gap-3 py-2 text-left">
                        <span className="flex w-[120px] shrink-0 items-center gap-2 truncate pt-px text-[12.5px] text-muted">
                          <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: projectColor(p, state.projects ?? []) }} />
                          <span className="truncate">{p.clientId ? clients.get(p.clientId)?.business || p.name : p.name}</span>
                        </span>
                        <span className="min-w-0 flex-1 break-words text-[13.5px] text-ink">{next!.title}</span>
                        <Icon name="right" size={14} className="mt-[3px] shrink-0 text-muted" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="order-6 min-w-0 shrink-0 empty:hidden">
              <WaitingCard today={today} />
            </div>

            <div className="order-7 min-w-0 shrink-0 empty:hidden">
              <HardCard today={today} />
            </div>

            {/* Last in the column and the one that gives way: it shows the rows that fit. */}
            <div className="order-8 min-w-0 shrink-0 empty:hidden lg:flex lg:min-h-0 lg:shrink lg:flex-col">
              <TravinyxCard />
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}

/**
 * What's waiting: things that need your yes (Yes / No), and what you're waiting on other people for, grouped by
 * person with one Chase button. Hidden when nothing is waiting.
 */
function WaitingCard({ today }: { today: string }) {
  const state = useAppState();
  const ui = useUI();
  const g = useMemo(() => waitingGroups(state, today), [state, today]);
  if (!g.yes.length && !g.people.length && !g.onTasks.length) return null;
  const sub = "mb-1.5 text-[12px] font-medium text-muted";
  const row = "flex items-start gap-3 border-t border-line py-2 first:border-t-0";
  const small = "h-[30px] px-3 text-[12.5px] py-0";
  return (
    <section className={card}>
      <h2 className={cardTitle}>Waiting</h2>
      {g.yes.length > 0 && (
        <div className="mb-3 last:mb-0">
          <p className={sub}>Needs your yes</p>
          <ul>
            {g.yes.map((t) => (
              <li key={t.id} className={row}>
                <button onClick={() => ui.openEdit(t.id)} className="min-w-0 flex-1 text-left">
                  <span className="block break-words text-[13.5px] leading-snug text-ink">{t.title}</span>
                  <span className="mt-0.5 block text-[12px] text-muted">
                    {t.waiting!.from ? `From ${t.waiting!.from}, ` : ""}
                    {ymdOf(t.waiting!.since) === today ? clock(new Date(t.waiting!.since).getTime()) : fmtDay(ymdOf(t.waiting!.since))}
                  </span>
                </button>
                <span className="flex shrink-0 gap-1.5">
                  <button onClick={() => answerYes(t.id)} className={`${primaryButton} ${small}`}>Yes</button>
                  <button onClick={() => answerNo(t.id)} className={`${outlineButton} ${small}`}>No</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {g.people.length > 0 && (
        <div className="mb-3 last:mb-0">
          <p className={sub}>Waiting on others</p>
          <ul>
            {g.people.map((p) => (
              <li key={p.who} className={row}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink">
                    {p.who}
                    <span className="pl-wait">{p.days === 0 ? "since today" : `${p.days} day${p.days === 1 ? "" : "s"}`}</span>
                  </p>
                  {p.tasks.map((t) => (
                    <button key={t.id} onClick={() => ui.openEdit(t.id)} className="mt-0.5 block w-full break-words text-left text-[12px] leading-snug text-muted hover:text-ink">
                      {t.title}
                    </button>
                  ))}
                </div>
                <button onClick={() => chasePerson(p.who)} className={`${outlineButton} ${small} shrink-0`}>Chase {p.who}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {g.onTasks.length > 0 && (
        <div className="mb-3 last:mb-0">
          <p className={sub}>Waiting on another task</p>
          <ul>
            {g.onTasks.map(({ task, blocker }) => (
              <li key={task.id} className={row}>
                <button onClick={() => ui.openEdit(task.id)} className="min-w-0 flex-1 text-left">
                  <span className="block break-words text-[13.5px] leading-snug text-ink">{task.title}</span>
                  <span className="mt-0.5 block text-[12px] text-muted">After {blocker ? blocker.title : "a task that's gone"}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-1 text-[12px] text-muted">Waiting things stay off your calendar, so auto-move leaves them alone.</p>
    </section>
  );
}

const ymdOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const HOME_BOXES: Box[] = ["do", "plan"];

const BOX_LABEL: Record<Box, { title: string; tone: string; axis: string }> = {
  do: { title: "Do now", tone: "var(--danger)", axis: "Urgent and important" },
  plan: { title: "Coming up", tone: "var(--accent)", axis: "Important, not urgent yet" },
  quick: { title: "Quick, or hand off", tone: "var(--warn)", axis: "Urgent, not important" },
  later: { title: "Later, or drop it", tone: "var(--ink-2)", axis: "Neither" },
};

/** Do now and Coming up (the plan box), the top 3 of each, as Eisenhower cards. Chips narrow it to a list or project; the rest is on Priorities. */
function PrioritiesCard({ today }: { today: string }) {
  const state = useAppState();
  const ui = useUI();
  const [saved] = usePref<string | null>("matrixFilter", null);
  const lists = [...state.lists].sort((a, b) => a.order - b.order);
  const projects = sortProjects(state.projects ?? []).filter((p) => p.status !== "done");
  const filter = saved && (lists.some((l) => `list:${l.id}` === saved) || projects.some((p) => `project:${p.id}` === saved)) ? saved : null;
  const boxes = useMemo(() => priorityBoxes(state, today, filter), [state, today, filter]);
  return (
    <section className={card}>
      <h2 className="mb-2.5 flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold">
          Priorities
          {filter && <span className="ml-2 text-[12px] font-normal text-muted">filtered on the Priorities page</span>}
        </span>
        <button onClick={() => ui.go("matrix")} className="text-[13px] font-medium text-accent hover:underline">
          Open Priorities
        </button>
      </h2>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {HOME_BOXES.map((id) => {
          const tasks = boxes[id];
          return (
            <div key={id} className="min-w-0 rounded-[var(--radius-md)] border-l-[3px] bg-sunken py-2.5 pl-3 pr-3" style={{ borderColor: BOX_LABEL[id].tone }}>
              <h3 className="flex justify-between text-[13px] font-semibold" style={{ color: BOX_LABEL[id].tone }}>
                {BOX_LABEL[id].title}
                <span className="font-medium tabular-nums text-muted">{tasks.length || ""}</span>
              </h3>
              <p className="mb-1.5 text-[11.5px] text-muted">{BOX_LABEL[id].axis}</p>
              {tasks.length === 0 && <p className="py-1 text-[13px] text-muted">Nothing here</p>}
              {tasks.slice(0, 3).map((t) => (
                <button
                  key={t.id}
                  onClick={() => ui.openEdit(t.id)}
                  className="block w-full break-words border-t border-line py-[5px] text-left text-[13px] first-of-type:border-t-0 hover:text-accent"
                >
                  {t.title}
                </button>
              ))}
              {tasks.length > 3 && (
                <button onClick={() => ui.go("matrix")} className="pt-0.5 text-[12px] font-medium text-accent hover:underline">
                  +{tasks.length - 3} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** One line for the day, the same all day, a new one tomorrow. */
const LINES = [
  "Discipline today builds freedom tomorrow.",
  "Do it tired. Do it anyway.",
  "One day at a time. Just today.",
  "You said you would. So you do.",
  "Small wins every day add up.",
  "Nobody's coming. It's on you, and that's good news.",
  "Feel like stopping? That's the day that counts.",
  "Finish the day you started.",
];

/** 75 Hard (or any "Name: Day N" countdown): the day, the bar, today's ticks in its space, and the day's line. */
function HardCard({ today }: { today: string }) {
  const state = useAppState();
  const c = useMemo(() => challengeFor(state, today), [state, today]);
  if (!c || c.day < 1) return null;
  const tone = state.lists.find((l) => l.name.toLowerCase() === c.name.toLowerCase())?.color ?? "var(--warn)";
  return (
    <section className={card}>
      <h2 className="mb-2 text-[13px] font-medium" style={{ color: tone }}>{c.name}</h2>
      <div className="flex items-baseline justify-between">
        <span className="font-display text-[24px] font-semibold">Day {c.day}</span>
        <span className="text-[14px] text-muted">of {c.of}</span>
      </div>
      <div className="mt-2.5 h-[7px] overflow-hidden rounded-full bg-sunken">
        <div className="h-full rounded-full" style={{ width: `${(c.day / c.of) * 100}%`, background: tone }} />
      </div>
      <p className="mt-2 text-[12.5px] text-muted">
        {c.of - c.day === 0 ? "Last day." : `${c.of - c.day} days to go.`}
        {c.total > 0 && ` Today: ${c.done} of ${c.total} done.`}
      </p>
      <p className="mt-3 rounded-[var(--radius-md)] bg-sunken px-3 py-2.5 text-[13.5px] leading-relaxed text-ink-2">{LINES[c.day % LINES.length]}</p>
    </section>
  );
}

/** The time, moving on exactly when the minute changes. */
function LiveClock({ className }: { className?: string }) {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setT(Date.now());
      timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    };
    timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    return () => clearTimeout(timer);
  }, []);
  return <span className={className}>{clock(t)}</span>;
}

function NowCard({ current, next, now, listName }: { current: Block | null; next?: Block; now: number; listName: (t: Task) => string | undefined }) {
  const ui = useUI();
  if (!current) {
    return (
      <section className={card}>
        <h2 className={cardTitle}>Now</h2>
        <p className="font-display text-[19px] font-semibold leading-snug">{next ? `Free until ${clock(next.start)}` : "Nothing else on today"}</p>
        {next && <p className="mt-1 text-[13px] text-muted">Next: {next.task.title}</p>}
      </section>
    );
  }
  const t = current.task;
  const pct = Math.min(100, Math.max(0, ((now - current.start) / (current.end - current.start)) * 100));
  const started = Math.round((now - current.start) / MIN);
  const left = Math.round((current.end - now) / MIN);
  return (
    <section className={`${card} border-accent shadow-[0_0_0_3px_var(--accent-soft)]`}>
      <h2 className={cardTitle}>
        Now
        <span className="font-semibold text-accent">
          {clock(current.start)} to {clock(current.end)}
        </span>
      </h2>
      <button onClick={() => ui.openEdit(t.id)} className="font-display block text-left text-[20px] font-semibold leading-snug md:text-[22px]">
        {t.title}
      </button>
      {listName(t) && <p className="mt-0.5 text-[13px] text-ink-2">{listName(t)}</p>}
      <span className="mb-1.5 mt-3.5 block h-1.5 overflow-hidden rounded-full bg-sunken">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </span>
      <p className="flex justify-between text-[12.5px] text-muted">
        <span>{started < 1 ? "Just started" : `Started ${fmtDuration(started)} ago`}</span>
        <span>{fmtDuration(Math.max(0, left))} left</span>
      </p>
      {t.status === "todo" && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <button className={primaryButton} onClick={() => toggleDone(t.id)}>Done</button>
          {t.kind === "flexible" && <button className={outlineButton} onClick={() => moveLater(t.id)}>Not done, move it</button>}
        </div>
      )}
      {t.status === "done" && <p className="mt-3 text-[13px] font-medium text-[#3f9b6e]">Done</p>}
    </section>
  );
}

function TimelineRow({
  time,
  small,
  faded,
  done,
  color,
  sub,
  hidden,
  onClick,
  children,
}: {
  time: number;
  small?: boolean;
  faded?: boolean;
  done?: boolean;
  color: string;
  sub?: string;
  /** Laid out but not shown: it didn't fit in the card. */
  hidden?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className={`relative ${small ? "py-[5px]" : "py-[7px]"} ${faded ? "opacity-60" : ""} ${hidden ? "invisible" : ""}`}>
      <span className={`absolute left-[-76px] w-[44px] text-right tabular-nums text-muted ${small ? "top-[6px] text-[11.5px]" : "top-[9px] text-[12.5px]"}`}>{clock(time)}</span>
      <span
        className={`absolute rounded-full border-2 ${small ? "left-[-19px] top-[11px] h-[8px] w-[8px] bg-surface" : "left-[-20px] top-[13px] h-[10px] w-[10px]"}`}
        style={{ borderColor: color, background: small ? undefined : color }}
      />
      <button onClick={onClick} className="block w-full text-left">
        <span className={`block ${small ? "text-[12.5px] text-muted" : "text-[14.5px] font-medium text-ink"} ${done ? "line-through decoration-line-strong" : ""}`}>{children}</span>
        {sub && <span className="block text-[12.5px] text-muted">{sub}</span>}
      </button>
    </li>
  );
}

/** Shows whenever there is free time today: 25 minutes on something that matters. */
function GapCard({ gap, candidates, today, now }: { gap?: { start: number; end: number }; candidates: Task[]; today: string; now: number }) {
  const ui = useUI();
  const [dismissed, setDismissed] = usePref<string | null>("gapDismissed", null);
  const [pick, setPick] = useState(0);
  if (!gap || !candidates.length || dismissed === today) return null;
  const t = candidates[pick % candidates.length];
  const inGap = gap.start <= now + MIN;
  return (
    <section className={`${card} border-accent bg-[linear-gradient(180deg,var(--accent-soft),var(--surface)_70%)]`}>
      <h2 className={cardTitle}>
        {inGap ? "You're free right now" : "You've got a gap"}
        <span className="font-semibold text-accent">
          {clock(gap.start)} to {clock(gap.end)}
        </span>
      </h2>
      <p className="font-display text-[16px] font-semibold leading-snug">25 minutes on {t.title}?</p>
      <p className="mt-1 text-[13px] text-ink-2">{t.day !== today ? (t.projectId ? "The next step on the project." : "Overdue, and it still matters.") : t.time ? "It was on today and didn't get done." : "It's on today with no time set."} Even part of it counts.</p>
      <div className="mt-3.5 flex flex-wrap gap-2">
        <button
          className={primaryButton}
          onClick={() => {
            startFocus({ id: t.id, title: t.title });
            ui.go("focus");
          }}
        >
          Start 25 min
        </button>
        {candidates.length > 1 && <button className={outlineButton} onClick={() => setPick(pick + 1)}>Something else</button>}
        <button className={outlineButton} onClick={() => setDismissed(today)}>Not today</button>
      </div>
    </section>
  );
}

const KIND_LABEL: Record<Coming["kind"], string> = { event: "", deadline: "deadline", countdown: "", project: "project due" };

function ComingRow({ c, today, hidden, onClick }: { c: Coming; today: string; hidden?: boolean; onClick: () => void }) {
  const days = Math.round((new Date(`${c.day}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400000);
  return (
    <li className={hidden ? "invisible" : ""}>
      <button onClick={onClick} className="flex w-full items-baseline gap-3 py-[6px] text-left">
        <span className="w-[108px] shrink-0 whitespace-nowrap text-[12.5px] tabular-nums text-muted">
          {fmtDay(c.day)}
          {c.time ? ` ${fmtTime(c.time)}` : ""}
        </span>
        <span className={`min-w-0 flex-1 break-words text-[13.5px] ${c.kind === "countdown" ? "font-semibold text-ink" : "text-ink"}`}>{c.title}</span>
        {c.kind === "countdown" ? (
          <span className="shrink-0 text-[12px] font-semibold text-accent">{days} day{days === 1 ? "" : "s"}</span>
        ) : (
          KIND_LABEL[c.kind] && <span className="shrink-0 text-[11.5px] text-muted">{KIND_LABEL[c.kind]}</span>
        )}
      </button>
    </li>
  );
}
