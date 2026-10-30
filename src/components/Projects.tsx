"use client";

import { useMemo, useState } from "react";
import { addLogEntry, deleteLogEntry, deleteProject, saveProject, toggleDone, uid, updateTask, useAppState } from "@/lib/store";
import { fmtDay, fmtDayLong, todayYmd, ymd } from "@/lib/dates";
import { COLUMNS, STATUS_NAMES, columnOf, doneSoFar, moveToColumn, progress, projectTasks, sortProjects, type Column } from "@/lib/projects";
import type { Client, Feature, Project, ProjectStatus, Task } from "@/lib/types";
import { Field, Segmented, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { QuickAdd } from "./QuickAdd";
import { PRIORITY_COLORS, usePref, useUI } from "./ui";

/* ---------- Small shared pieces ---------- */

export function Progress({ done, total, className = "" }: { done: number; total: number; className?: string }) {
  const pct = total ? (done / total) * 100 : 0;
  return (
    <span className={`block h-1.5 overflow-hidden rounded-full bg-sunken ${className}`}>
      <span className="block h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${pct}%` }} />
    </span>
  );
}

const STATUS_TONE: Record<ProjectStatus, string> = {
  planning: "var(--muted)",
  active: "var(--accent)",
  paused: "var(--warn)",
  done: "#3f9b6e",
};

export function StatusPill({ status }: { status: ProjectStatus }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-ink-2">
      <span className="h-[7px] w-[7px] rounded-full" style={{ background: STATUS_TONE[status] }} />
      {STATUS_NAMES[status]}
    </span>
  );
}

/** What to pick up next: something already started, else the most important open one. */
function nextUp(tasks: Task[]): Task | undefined {
  const open = tasks.filter((t) => t.status === "todo");
  return open.find((t) => t.doing) ?? [...open].sort((a, b) => b.priority - a.priority || ((a.day ?? a.deadline ?? "9999") < (b.day ?? b.deadline ?? "9999") ? -1 : 1))[0];
}

export function ProjectCard({ project, client, showClient = true }: { project: Project; client?: Client; showClient?: boolean }) {
  const state = useAppState();
  const ui = useUI();
  const tasks = projectTasks(state, project.id);
  const p = progress(tasks);
  const next = project.status === "done" ? undefined : nextUp(tasks);
  return (
    <button
      onClick={() => ui.go(`project:${project.id}`)}
      className="flex w-full flex-col gap-2.5 rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5 text-left transition-colors duration-200 hover:border-line-strong"
    >
      <span className="flex w-full items-baseline gap-3">
        <span className="min-w-0 flex-1">
          <span className="font-display block truncate text-[15px] font-semibold text-ink">{project.name}</span>
          {showClient && client && <span className="block truncate text-[12.5px] text-muted">{client.business || client.name}</span>}
        </span>
        <StatusPill status={project.status} />
      </span>
      <span className="flex w-full items-center gap-3">
        <Progress done={p.done} total={p.total} className="flex-1" />
        <span className="shrink-0 text-[12px] tabular-nums text-muted">
          {p.total ? `${p.done} of ${p.total} done` : "No to-dos yet"}
        </span>
      </span>
      {next && (
        <span className="flex w-full items-center gap-2 text-[12.5px] text-ink-2">
          <span className="shrink-0 text-muted">{next.doing ? "Doing" : "Next"}</span>
          <span className="truncate">{next.title}</span>
        </span>
      )}
    </button>
  );
}

function Header({ title, onMenu, children }: { title: React.ReactNode; onMenu: () => void; children?: React.ReactNode }) {
  return (
    <header className="mx-auto flex w-full max-w-[1040px] items-center gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-10 md:pb-4 md:pt-7">
      <button onClick={onMenu} className="order-last -mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Clients">
        <Icon name="menu" />
      </button>
      <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">{title}</h1>
      {children}
    </header>
  );
}

/* ---------- All projects ---------- */

export function ProjectsHome({ onMenu }: { onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const clients = useMemo(() => new Map((state.clients ?? []).map((c) => [c.id, c])), [state.clients]);
  const projects = sortProjects(state.projects ?? []);
  const [showDone, setShowDone] = usePref("showDoneProjects", false);
  const groups = (["active", "planning", "paused", "done"] as ProjectStatus[])
    .map((status) => ({ status, projects: projects.filter((p) => p.status === status) }))
    .filter((g) => g.projects.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header title="Projects" onMenu={onMenu}>
        <button onClick={() => ui.openProject()} className={`${ghostButton} hidden md:inline-flex`}>
          <Icon name="plus" size={15} /> New project
        </button>
      </Header>
      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-32 md:px-10 md:pb-10">
        <div className="mx-auto max-w-[1040px]">
          {projects.length === 0 && (
            <div className="mt-20 text-center">
              <p className="font-display text-[15px] font-medium text-ink-2">No projects yet</p>
              <p className="mt-1 text-[13px] text-muted">Add a client, then the work you&apos;re doing for them.</p>
              <div className="mt-4 flex justify-center gap-2">
                <button onClick={() => ui.openClient()} className={primaryButton}>Add a client</button>
                <button onClick={() => ui.openProject()} className={ghostButton}>New project</button>
              </div>
            </div>
          )}
          {groups.map((g) => {
            const folded = g.status === "done" && !showDone;
            return (
              <section key={g.status} className="mb-7">
                <button
                  onClick={() => g.status === "done" && setShowDone(!showDone)}
                  className="mb-2 flex items-center gap-1.5 py-1 text-left"
                  aria-expanded={g.status === "done" ? !folded : undefined}
                >
                  {g.status === "done" && <Icon name={folded ? "right" : "down"} size={13} className="text-muted" />}
                  <span className="text-[13px] font-semibold text-ink">{STATUS_NAMES[g.status]}</span>
                  <span className="text-[12px] tabular-nums text-muted">{g.projects.length}</span>
                </button>
                {!folded && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {g.projects.map((p) => (
                      <ProjectCard key={p.id} project={p} client={p.clientId ? clients.get(p.clientId) : undefined} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          <button onClick={() => ui.openProject()} className={`${ghostButton} -ml-2 md:hidden`}>
            <Icon name="plus" size={15} /> New project
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- One project ---------- */

type Tab = "board" | "parts" | "log";

export function ProjectView({ projectId, onMenu }: { projectId: string; onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const project = (state.projects ?? []).find((p) => p.id === projectId);
  const [tab, setTab] = usePref<Tab>("projectTab", "board");
  const [part, setPart] = useState<string | null>(null);
  if (!project) return null;

  const client = project.clientId ? (state.clients ?? []).find((c) => c.id === project.clientId) : undefined;
  const tasks = projectTasks(state, project.id);
  const p = progress(tasks);
  const parts = new Map(project.features.map((f) => [f.id, f]));
  const shownPart = part && parts.has(part) ? part : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header title={project.name} onMenu={onMenu}>
        <button onClick={() => ui.openProject(project.id)} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Edit project">
          <Icon name="edit" size={16} />
        </button>
      </Header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-32 md:px-10 md:pb-10">
        <div className="mx-auto max-w-[1040px]">
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
            {client && (
              <button onClick={() => ui.go(`client:${client.id}`)} className="flex items-center gap-1.5 font-medium text-ink hover:text-accent">
                <Icon name="user" size={14} className="text-muted" />
                {client.business || client.name}
                {client.business && client.name && <span className="font-normal text-muted">{client.name}</span>}
              </button>
            )}
            <StatusPill status={project.status} />
            {project.start && <span className="text-muted">Started {fmtDay(project.start)}</span>}
            {project.due && <span className="text-muted">Due {fmtDay(project.due)}</span>}
          </div>

          <div className="mb-6 rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5">
            <div className="mb-2 flex items-baseline gap-2">
              <span className="font-display text-[26px] font-semibold leading-none tabular-nums">{p.pct}%</span>
              <span className="text-[13px] text-muted">{p.total ? `${p.done} of ${p.total} to-dos done` : "Add to-dos to track how far along it is"}</span>
            </div>
            <Progress done={p.done} total={p.total} />
            {project.notes && <p className="mt-3 whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2">{project.notes}</p>}
          </div>

          <div className="mb-5 flex gap-5 border-b border-line">
            {([
              { value: "board", label: "Board" },
              { value: "parts", label: "Parts" },
              { value: "log", label: "Done so far" },
            ] as { value: Tab; label: string }[]).map((t) => (
              <button
                key={t.value}
                onClick={() => setTab(t.value)}
                aria-current={tab === t.value ? "page" : undefined}
                className={`-mb-px border-b-2 pb-2 text-[13.5px] font-medium transition-colors ${tab === t.value ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "board" && (
            <>
              {project.features.length > 0 && (
                <div className="thin-scroll -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
                  <Chip on={!shownPart} onClick={() => setPart(null)}>All parts</Chip>
                  {project.features.map((f) => (
                    <Chip key={f.id} on={shownPart === f.id} onClick={() => setPart(f.id)}>{f.title}</Chip>
                  ))}
                </div>
              )}
              <div className="mb-5 max-w-[560px]">
                <QuickAdd
                  key={shownPart ?? "all"}
                  defaults={{ projectId: project.id, featureId: shownPart, listId: project.listId }}
                  placeholder={shownPart ? `Add to ${parts.get(shownPart)!.title}` : "Add a to-do to this project"}
                />
              </div>
              <Board tasks={shownPart ? tasks.filter((t) => t.featureId === shownPart) : tasks} parts={parts} />
            </>
          )}
          {tab === "parts" && <Parts project={project} tasks={tasks} />}
          {tab === "log" && <Log project={project} tasks={tasks} />}
        </div>
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-[5px] text-[13px] font-medium transition-colors ${
        on ? "bg-ink text-canvas" : "bg-sunken text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

const byImportance = (a: Task, b: Task) =>
  b.priority - a.priority || ((a.day ?? a.deadline ?? "9999") < (b.day ?? b.deadline ?? "9999") ? -1 : 1) || (a.createdAt < b.createdAt ? -1 : 1);

const DONE_SHOWN = 8;

/** To do, Doing, Done. Drag between columns, or tap the dots to move a card on a phone. */
function Board({ tasks, parts }: { tasks: Task[]; parts: Map<string, Feature> }) {
  const [over, setOver] = useState<Column | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [allDone, setAllDone] = useState(false);

  const move = (id: string, to: Column) => {
    const t = tasks.find((x) => x.id === id);
    if (t && columnOf(t) !== to) updateTask(id, moveToColumn(t, to));
    setMoving(null);
  };

  return (
    <div className="thin-scroll -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
      {COLUMNS.map((c) => {
        let cards = tasks.filter((t) => columnOf(t) === c.id);
        cards = c.id === "done" ? cards.sort((a, b) => ((a.closedAt ?? "") < (b.closedAt ?? "") ? 1 : -1)) : cards.sort(byImportance);
        const hidden = c.id === "done" && !allDone ? Math.max(0, cards.length - DONE_SHOWN) : 0;
        if (hidden) cards = cards.slice(0, DONE_SHOWN);
        const count = tasks.filter((t) => columnOf(t) === c.id).length;
        return (
          <section
            key={c.id}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(c.id);
            }}
            onDragLeave={() => setOver((o) => (o === c.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData("text/plain");
              if (id) move(id, c.id);
            }}
            className={`flex w-[82vw] max-w-[340px] shrink-0 snap-start flex-col rounded-[var(--radius-lg)] border bg-panel p-2 transition-colors md:w-auto md:max-w-none ${
              over === c.id ? "border-accent" : "border-transparent"
            }`}
          >
            <div className="flex items-baseline gap-2 px-1.5 pb-2 pt-1">
              <h2 className="font-display text-[14px] font-semibold">{c.title}</h2>
              <span className="text-[12px] tabular-nums text-muted">{count || ""}</span>
            </div>
            <ul className="flex flex-col gap-1.5">
              {cards.length === 0 && <li className="px-1.5 pb-2 text-[12.5px] text-muted">{c.id === "doing" ? "Drag something here when you start it." : "Nothing here."}</li>}
              {cards.map((t) => (
                <Card
                  key={t.id}
                  task={t}
                  part={t.featureId ? parts.get(t.featureId) : undefined}
                  column={c.id}
                  moving={moving === t.id}
                  onMoveMenu={() => setMoving(moving === t.id ? null : t.id)}
                  onMove={(to) => move(t.id, to)}
                />
              ))}
            </ul>
            {hidden > 0 && (
              <button onClick={() => setAllDone(true)} className="mt-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 text-left text-[12.5px] font-medium text-muted hover:text-ink">
                Show {hidden} more
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function whenText(t: Task) {
  if (t.status === "done") return t.closedAt ? `Done ${fmtDay(ymd(new Date(t.closedAt)))}` : "";
  if (t.day) return fmtDay(t.day);
  if (t.deadline) return `Due ${fmtDay(t.deadline)}`;
  return "";
}

function Card({
  task,
  part,
  column,
  moving,
  onMoveMenu,
  onMove,
}: {
  task: Task;
  part?: Feature;
  column: Column;
  moving: boolean;
  onMoveMenu: () => void;
  onMove: (to: Column) => void;
}) {
  const ui = useUI();
  const done = task.status === "done";
  const when = whenText(task);
  const overdue = !done && ((task.day ?? task.deadline) ?? "9999") < todayYmd();
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="rounded-[var(--radius-md)] bg-surface shadow-[0_1px_2px_rgba(26,22,16,0.06)]"
    >
      <div className="flex items-start gap-2.5 px-2.5 py-2.5">
        <button
          onClick={() => toggleDone(task.id)}
          className="mt-[2px] flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px]"
          style={{ borderColor: done ? "var(--line-strong)" : PRIORITY_COLORS[task.priority], background: done ? "var(--line-strong)" : undefined }}
          aria-label={done ? "Mark not done" : "Mark done"}
        >
          {done && <Icon name="check" size={10} className="text-surface" />}
        </button>
        <button onClick={() => ui.openEdit(task.id)} className="flex min-w-0 flex-1 flex-col gap-1 text-left">
          <span className={`text-[13.5px] leading-snug ${done ? "text-muted line-through decoration-line-strong" : "text-ink"}`}>{task.title}</span>
          {(part || when || task.kind === "fixed") && (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
              {part && <span className="rounded-[4px] bg-sunken px-1.5 py-px text-ink-2">{part.title}</span>}
              {when && <span className={overdue ? "text-danger" : ""}>{when}</span>}
              {task.kind === "fixed" && <Icon name="lock" size={10} />}
            </span>
          )}
        </button>
        <button
          onClick={onMoveMenu}
          className={`-mr-1 shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors ${moving ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover hover:text-ink"}`}
          aria-label="Move to another column"
          aria-expanded={moving}
        >
          <Icon name="grip" size={14} />
        </button>
      </div>
      {moving && (
        <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5 pl-[36px]">
          {COLUMNS.filter((c) => c.id !== column).map((c) => (
            <button key={c.id} onClick={() => onMove(c.id)} className="rounded-full bg-sunken px-2.5 py-[4px] text-[12.5px] font-medium text-ink-2 hover:text-ink">
              {c.title}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

/** Each part of the job with its own progress, in the order you set them. */
function Parts({ project, tasks }: { project: Project; tasks: Task[] }) {
  const ui = useUI();
  const groups: { id: string | null; title: string; tasks: Task[] }[] = [
    ...project.features.map((f) => ({ id: f.id, title: f.title, tasks: tasks.filter((t) => t.featureId === f.id) })),
    { id: null, title: "Not in a part", tasks: tasks.filter((t) => !t.featureId || !project.features.some((f) => f.id === t.featureId)) },
  ].filter((g) => g.id !== null || g.tasks.length);

  if (!project.features.length && !tasks.length) {
    return (
      <div className="mt-10 text-center">
        <p className="font-display text-[15px] font-medium text-ink-2">No parts yet</p>
        <p className="mt-1 text-[13px] text-muted">Split the job into what they&apos;re getting: the website, the booking, the emails.</p>
        <button onClick={() => ui.openProject(project.id)} className={`${primaryButton} mt-4`}>Add parts</button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {groups.map((g) => (
        <PartCard key={g.id ?? "none"} project={project} partId={g.id} title={g.title} tasks={g.tasks} />
      ))}
    </div>
  );
}

function PartCard({ project, partId, title, tasks }: { project: Project; partId: string | null; title: string; tasks: Task[] }) {
  const ui = useUI();
  const [adding, setAdding] = useState(false);
  const p = progress(tasks);
  const open = tasks.filter((t) => t.status === "todo").sort(byImportance);
  const finished = p.total > 0 && p.done === p.total;
  return (
    <section className="rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5">
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="font-display min-w-0 flex-1 truncate text-[14.5px] font-semibold">{title}</h3>
        <span className={`shrink-0 text-[12px] tabular-nums ${finished ? "font-medium text-[#3f9b6e]" : "text-muted"}`}>
          {p.total ? (finished ? "Done" : `${p.done} of ${p.total}`) : "Nothing yet"}
        </span>
      </div>
      <Progress done={p.done} total={p.total} className="mb-2.5" />
      <ul>
        {open.map((t) => (
          <li key={t.id} className="flex items-center gap-2.5 py-[5px]">
            <button
              onClick={() => toggleDone(t.id)}
              className="h-[15px] w-[15px] shrink-0 rounded-[4px] border-[1.5px]"
              style={{ borderColor: PRIORITY_COLORS[t.priority] }}
              aria-label={`Mark ${t.title} done`}
            />
            <button onClick={() => ui.openEdit(t.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{t.title}</span>
              {t.doing && <span className="shrink-0 text-[11.5px] font-medium text-accent">Doing</span>}
              {whenText(t) && <span className="shrink-0 text-[11.5px] text-muted">{whenText(t)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="mt-2">
          <QuickAdd autoFocus defaults={{ projectId: project.id, featureId: partId, listId: project.listId }} placeholder={`Add to ${title}`} />
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="mt-1 flex items-center gap-2 py-1 text-[13px] text-muted hover:text-ink">
          <Icon name="plus" size={14} /> Add a to-do
        </button>
      )}
    </section>
  );
}

/** Everything finished, plus notes like "Call with Nestor, he picked the dark look", newest first. */
function Log({ project, tasks }: { project: Project; tasks: Task[] }) {
  const ui = useUI();
  const [text, setText] = useState("");
  const [day, setDay] = useState(() => todayYmd());
  const lines = doneSoFar(project, tasks);
  const byDay: { day: string; lines: typeof lines }[] = [];
  for (const l of lines) {
    const d = ymd(new Date(l.at));
    const last = byDay[byDay.length - 1];
    if (last?.day === d) last.lines.push(l);
    else byDay.push({ day: d, lines: [l] });
  }

  const add = () => {
    if (!text.trim()) return;
    // A note for today gets the time now; one for another day sits at midday so it sorts sensibly.
    const at = day === todayYmd() ? new Date().toISOString() : new Date(`${day}T12:00:00`).toISOString();
    addLogEntry(project.id, text.trim(), at);
    setText("");
  };

  return (
    <div className="max-w-[720px]">
      <form
        className="mb-6 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className={`${inputClass} min-w-[220px] flex-1 basis-[320px]`} placeholder="Add a note, e.g. Call with Nestor, he picked the dark look" value={text} onChange={(e) => setText(e.target.value)} />
        <span className="flex flex-1 gap-2 md:flex-none">
          <input type="date" className={`${inputClass.replace("w-full ", "")} min-w-0 flex-1 md:w-[150px]`} value={day} max={todayYmd()} onChange={(e) => setDay(e.target.value || todayYmd())} aria-label="When" />
          <button type="submit" className={primaryButton} disabled={!text.trim()}>Add</button>
        </span>
      </form>

      {lines.length === 0 && <p className="text-[13px] text-muted">Finished to-dos and your notes show up here, so you can see how far you&apos;ve come.</p>}

      {byDay.map((g) => (
        <section key={g.day} className="mb-5">
          <h3 className="mb-1 text-[13px] font-semibold text-ink">{fmtDayLong(g.day)}</h3>
          <ul>
            {g.lines.map((l) => (
              <li key={l.id} className="group flex items-start gap-2.5 py-[5px]">
                <Icon name={l.kind === "task" ? "check" : "note"} size={14} className={`mt-[3px] shrink-0 ${l.kind === "task" ? "text-[#3f9b6e]" : "text-muted"}`} />
                {l.kind === "task" ? (
                  <button onClick={() => ui.openEdit(l.id)} className="min-w-0 flex-1 text-left text-[13.5px] text-ink hover:text-accent">{l.text}</button>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 whitespace-pre-line text-[13.5px] text-ink-2">{l.text}</span>
                    <button
                      onClick={() => confirm("Delete this note?") && deleteLogEntry(project.id, l.id)}
                      className="p-0.5 text-muted opacity-0 hover:text-ink group-hover:opacity-100"
                      aria-label="Delete note"
                    >
                      <Icon name="x" size={13} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ---------- Add or edit a project ---------- */

const STATUSES: ProjectStatus[] = ["planning", "active", "paused", "done"];

type ProjectForm = Omit<Project, "id" | "createdAt" | "log" | "updatedAt">;

export function ProjectEditor({
  projectId,
  clientId,
  onClose,
  onSaved,
  onDeleted,
}: {
  projectId?: string;
  clientId?: string;
  onClose: () => void;
  onSaved?: (p: Project) => void;
  onDeleted?: () => void;
}) {
  const state = useAppState();
  const existing = projectId ? (state.projects ?? []).find((p) => p.id === projectId) : undefined;
  const defaultList = state.lists.find((l) => l.name.toLowerCase() === "travinyx")?.id ?? null;
  const [form, setForm] = useState<ProjectForm>(() =>
    existing
      ? { clientId: existing.clientId, name: existing.name, notes: existing.notes, status: existing.status, start: existing.start, due: existing.due, listId: existing.listId, features: existing.features }
      : { clientId: clientId ?? null, name: "", notes: "", status: "active", start: todayYmd(), due: null, listId: defaultList, features: [] },
  );
  const [partText, setPartText] = useState("");
  const set = (patch: Partial<ProjectForm>) => setForm((f) => ({ ...f, ...patch }));
  if (projectId && !existing) return null;

  const addPart = () => {
    if (!partText.trim()) return;
    set({ features: [...form.features, { id: uid(), title: partText.trim() }] });
    setPartText("");
  };

  const save = () => {
    if (!form.name.trim()) return;
    const saved = saveProject({ ...form, name: form.name.trim(), features: form.features.filter((f) => f.title.trim()), id: existing?.id });
    onSaved?.(saved);
    onClose();
  };

  const used = (partId: string) => state.tasks.filter((t) => t.projectId === existing?.id && t.featureId === partId).length;

  const footer = (
    <>
      {existing && (
        <button
          className={`${ghostButton} px-2.5 hover:text-danger`}
          onClick={() => {
            if (confirm(`Delete "${existing.name}"? Its to-dos stay in your lists.`)) {
              deleteProject(existing.id);
              onDeleted?.();
              onClose();
            }
          }}
          aria-label="Delete project"
          title="Delete project"
        >
          <Icon name="trash" size={16} />
        </button>
      )}
      <div className="flex-1" />
      <button className={ghostButton} onClick={onClose}>Cancel</button>
      <button className={primaryButton} onClick={save} disabled={!form.name.trim()}>{existing ? "Save" : "Add project"}</button>
    </>
  );

  return (
    <Sheet title={existing ? "Project" : "New project"} onClose={onClose} footer={footer}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input
          className="font-display mb-4 w-full bg-transparent text-[20px] font-semibold text-ink outline-none placeholder:text-muted"
          placeholder="e.g. Website and office"
          value={form.name}
          autoFocus={!existing}
          onChange={(e) => set({ name: e.target.value })}
        />
        <Field label="Client">
          <select className={inputClass} value={form.clientId ?? ""} onChange={(e) => set({ clientId: e.target.value || null })}>
            <option value="">No client</option>
            {(state.clients ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.business ? `${c.business}${c.name ? ` (${c.name})` : ""}` : c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <Segmented className="w-full" value={form.status} onChange={(status) => set({ status })} options={STATUSES.map((s) => ({ value: s, label: STATUS_NAMES[s] }))} />
        </Field>
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Started">
            <input type="date" className={inputClass} value={form.start ?? ""} onChange={(e) => set({ start: e.target.value || null })} />
          </Field>
          <Field label="Due">
            <input type="date" className={inputClass} value={form.due ?? ""} onChange={(e) => set({ due: e.target.value || null })} />
          </Field>
        </div>

        <Field label="Parts" hint="What they're getting, e.g. Website, Booking, Emails. Each to-do can sit in one, and each shows its own progress.">
          <ul>
            {form.features.map((f, i) => (
              <li key={f.id} className="group flex items-center gap-2 py-0.5">
                <span className="w-4 shrink-0 text-right text-[12px] tabular-nums text-muted">{i + 1}</span>
                <input
                  className="min-w-0 flex-1 rounded-[var(--radius-sm)] bg-transparent px-1.5 py-1 text-[13.5px] text-ink outline-none hover:bg-sunken focus:bg-sunken"
                  value={f.title}
                  onChange={(e) => set({ features: form.features.map((x) => (x.id === f.id ? { ...x, title: e.target.value } : x)) })}
                />
                <button
                  type="button"
                  onClick={() => {
                    const n = used(f.id);
                    if (!n || confirm(`Remove "${f.title}"? Its ${n} to-do${n === 1 ? "" : "s"} stay in the project.`)) {
                      set({ features: form.features.filter((x) => x.id !== f.id) });
                    }
                  }}
                  className="p-0.5 text-muted hover:text-ink md:opacity-0 md:group-hover:opacity-100"
                  aria-label={`Remove ${f.title}`}
                >
                  <Icon name="x" size={13} />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2 py-1">
            <Icon name="plus" size={15} className="shrink-0 text-muted" />
            <input
              className="flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
              placeholder="Add a part"
              value={partText}
              onChange={(e) => setPartText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addPart();
                }
              }}
              onBlur={addPart}
            />
          </div>
        </Field>

        <Field label="To-dos go in" hint="So Find a time puts them inside that list's hours.">
          <select className={inputClass} value={form.listId ?? ""} onChange={(e) => set({ listId: e.target.value || null })}>
            <option value="">Inbox</option>
            {state.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="Notes">
          <textarea className={`${inputClass} min-h-[80px] resize-y`} placeholder="What it is, what was agreed" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
