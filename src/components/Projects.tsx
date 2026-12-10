"use client";

import { useMemo, useState } from "react";
import { addLogEntry, addProjectLink, deleteLogEntry, deleteProject, deleteProjectLink, saveProject, toggleDone, uid, updateTask, useAppState } from "@/lib/store";
import { fmtDay, fmtDayLong, todayYmd, ymd } from "@/lib/dates";
import { COLUMNS, PROJECT_COLORS, STATUS_NAMES, columnOf, doneSoFar, moveToColumn, nextUp, progress, projectColor, projectTasks, sortProjects, type Column } from "@/lib/projects";
import type { Client, Feature, Project, ProjectMethod, ProjectStatus, Task } from "@/lib/types";
import { noteTarget } from "@/lib/home";
import { waitedText } from "@/lib/waiting";
import { filterNotes, slug, taskCode, useNotes, type Note } from "@/lib/notes";
import { NoteComposer, NoteFeed, NotePost } from "./Notes";
import { Field, Segmented, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { QuickAdd } from "./QuickAdd";
import { PRIORITY_COLORS, useNow, usePref, useUI } from "./ui";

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
  // Like the sidebar: client work, then your own projects, then finished ones folded away.
  const forClient = (p: Project) => !!p.clientId && clients.has(p.clientId);
  const groups = [
    { key: "clients", title: "Clients", projects: projects.filter((p) => p.status !== "done" && forClient(p)) },
    { key: "personal", title: "Personal projects", projects: projects.filter((p) => p.status !== "done" && !forClient(p)) },
    { key: "done", title: STATUS_NAMES.done, projects: projects.filter((p) => p.status === "done") },
  ].filter((g) => g.projects.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header title="Projects" onMenu={onMenu}>
        <button onClick={() => ui.openProject()} className={`${ghostButton} hidden md:inline-flex`}>
          <Icon name="plus" size={15} /> New project
        </button>
      </Header>
      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-10 md:pb-10">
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
            const folded = g.key === "done" && !showDone;
            return (
              <section key={g.key} className="mb-7">
                <button
                  onClick={() => g.key === "done" && setShowDone(!showDone)}
                  className="mb-2 flex items-center gap-1.5 py-1 text-left"
                  aria-expanded={g.key === "done" ? !folded : undefined}
                >
                  {g.key === "done" && <Icon name={folded ? "right" : "down"} size={13} className="text-muted" />}
                  <span className="text-[13px] font-semibold text-ink">{g.title}</span>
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

type Tab = "board" | "parts" | "log" | "files";

/** `initialPart` comes from picking a part under the project in the sidebar: it opens the board on that part. */
export function ProjectView({ projectId, initialPart = null, onMenu }: { projectId: string; initialPart?: string | null; onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const project = (state.projects ?? []).find((p) => p.id === projectId);
  const [savedTab, setTab] = usePref<Tab>("projectTab", "board");
  const [pickedTab, setPickedTab] = useState(false);
  const tab: Tab = initialPart && !pickedTab ? "board" : savedTab;
  const [part, setPart] = useState<string | null>(initialPart);
  const [folded, setFolded] = usePref<boolean>("projectNotesFolded", false);
  const [full, setFull] = useState(false);
  // The Doing card the notes go under, per project, remembered on this device.
  const [writingOn, setWritingOn] = usePref<Record<string, string>>("writingOn", {});
  if (!project) return null;

  const client = project.clientId ? (state.clients ?? []).find((c) => c.id === project.clientId) : undefined;
  const space = state.lists.find((l) => l.id === project.listId);
  const tasks = projectTasks(state, project.id);
  const p = progress(tasks);
  const parts = new Map(project.features.map((f) => [f.id, f]));
  const shownPart = part && parts.has(part) ? part : null;
  // A note written during this project's block links to that block.
  const target = noteTarget(state, now);
  const linkTask = target && target.projectId === project.id ? target : undefined;
  // Like headers in a build log: notes go under the Doing card you picked (the one you last started), else the
  // block on now. Several in Doing? Pick which one above the box.
  const doing = tasks.filter((t) => columnOf(t) === "doing").sort((a, b) => (taskCode(a.title) ?? a.title).localeCompare(taskCode(b.title) ?? b.title, undefined, { numeric: true }));
  const writeTask = doing.find((t) => t.id === writingOn[project.id]) ?? (linkTask && doing.includes(linkTask) ? linkTask : doing[0]) ?? linkTask;
  const pickWrite = (id: string) => setWritingOn({ ...writingOn, [project.id]: id });
  const notesProps = { doing, writeTask, onPickWrite: pickWrite };

  if (full) return <ProjectNotesFull project={project} linkTask={writeTask} onBack={() => setFull(false)} onMenu={onMenu} />;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <Header title={project.name} onMenu={onMenu}>
          <button onClick={() => ui.openProject(project.id)} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Edit project">
            <Icon name="edit" size={16} />
          </button>
        </Header>

        <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-10 md:pb-10">
          <div className="mx-auto max-w-[1040px]">
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
              <span className="h-[11px] w-[11px] shrink-0 rounded-[3px]" style={{ background: projectColor(project, state.projects ?? []) }} aria-hidden />
              {client ? (
                <button onClick={() => ui.go(`client:${client.id}`)} className="flex items-center gap-1.5 font-medium text-ink hover:text-accent">
                  <Icon name="user" size={14} className="text-muted" />
                  {client.business || client.name}
                </button>
              ) : (
                <span className="rounded-full bg-[rgba(201,130,25,0.14)] px-2.5 py-[2px] text-[12px] font-semibold text-[#8a5a00]">Personal project</span>
              )}
              <span className="text-muted">{METHOD_NAMES[project.method ?? "kanban"]}</span>
              <StatusPill status={project.status} />
              {project.start && <span className="text-muted">Started {fmtDay(project.start)}</span>}
              {project.due && <span className="text-muted">Due {fmtDay(project.due)}</span>}
              {space && (
                <button onClick={() => ui.go(`list:${space.id}`)} className="flex items-center gap-1.5 text-muted hover:text-ink">
                  <span className="h-[7px] w-[7px] rounded-full" style={{ background: space.color }} />
                  {space.name} space
                </button>
              )}
              {project.folder && (
                <button onClick={() => navigator.clipboard?.writeText(project.folder!)} title="Copy the folder path" className="flex items-center gap-1.5 text-muted hover:text-ink">
                  <Icon name="folder" size={13} />
                  {project.folder}
                </button>
              )}
            </div>

            <div className="mb-5 rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5 md:px-5">
              <div className="mb-2 flex items-baseline gap-2">
                <span className="font-display text-[28px] font-semibold leading-none tabular-nums">{p.pct}%</span>
                <span className="text-[13px] text-muted">{p.total ? `${p.done} of ${p.total} to-dos done` : "Add to-dos to track how far along it is"}</span>
              </div>
              <Progress done={p.done} total={p.total} />
              {project.notes && <Description key={project.id} text={project.notes} />}
            </div>

            {project.features.length > 0 && project.method !== "list" && <PartsBar project={project} tasks={tasks} shown={shownPart} onPick={setPart} />}

            <div className="mb-5 flex gap-5 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none]">
              {([
                { value: "board", label: shownPart ? parts.get(shownPart)!.title : project.method === "list" ? "To-dos" : "Board" },
                { value: "parts", label: project.method === "stages" ? "Stages" : "Parts" },
                { value: "log", label: "Done so far" },
                { value: "files", label: "Files and links" },
              ] as { value: Tab; label: string }[]).map((t) => (
                <button
                  key={t.value}
                  onClick={() => {
                    setPickedTab(true);
                    setTab(t.value);
                  }}
                  aria-current={tab === t.value ? "page" : undefined}
                  className={`max-w-[220px] shrink-0 truncate border-b-2 pb-2 text-[13.5px] font-medium transition-colors ${tab === t.value ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === "board" && project.method === "list" && <PartCard project={project} partId={null} title="To-dos" tasks={tasks} />}
            {tab === "board" && project.method !== "list" && (
              <>
                <div className="mb-5 max-w-[560px]">
                  <QuickAdd
                    key={shownPart ?? "all"}
                    defaults={{ projectId: project.id, featureId: shownPart, listId: project.listId }}
                    placeholder={shownPart ? `Add to ${parts.get(shownPart)!.title}` : "Add a to-do to this project"}
                  />
                </div>
                <Board
                  tasks={shownPart ? tasks.filter((t) => t.featureId === shownPart) : tasks}
                  parts={parts}
                  onStarted={(id) => {
                    pickWrite(id);
                    setFolded(false);
                  }}
                />
              </>
            )}
            {tab === "parts" && <Parts project={project} tasks={tasks} />}
            {tab === "log" && <Log project={project} tasks={tasks} />}
            {tab === "files" && <Links project={project} />}

            {/* On narrower screens the notes sit under the board. */}
            <section className="mt-8 overflow-hidden rounded-[var(--radius-lg)] border border-line bg-surface lg:hidden">
              <ProjectNotes project={project} part={shownPart} {...notesProps} onFull={() => setFull(true)} />
            </section>
          </div>
        </div>
      </div>

      {folded ? (
        <aside className="hidden w-[46px] shrink-0 flex-col items-center border-l border-line bg-surface pt-5 lg:flex">
          <button onClick={() => setFolded(false)} className="flex flex-col items-center gap-2 rounded-[var(--radius-md)] px-1.5 py-2 text-muted hover:bg-hover hover:text-ink" title="Show the notes">
            <Icon name="note" size={17} />
            <span className="text-[12px] font-medium [writing-mode:vertical-rl]">Notes</span>
          </button>
        </aside>
      ) : (
        <aside className="hidden w-[340px] shrink-0 flex-col border-l border-line bg-surface lg:flex">
          <ProjectNotes project={project} part={shownPart} {...notesProps} onFull={() => setFull(true)} onFold={() => setFolded(true)} />
        </aside>
      )}
    </div>
  );
}

export const METHOD_NAMES: Record<ProjectMethod, string> = { kanban: "Kanban", stages: "Stages", list: "Simple list" };

/** The project's description: the first few lines, the rest one tap away. */
function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 320 || text.split("\n").length > 4;
  return (
    <div className="mt-3">
      <p className={`whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2 ${long && !open ? "line-clamp-4" : ""}`}>{text}</p>
      {long && (
        <button onClick={() => setOpen((o) => !o)} className="mt-1 text-[12.5px] font-medium text-accent hover:underline">
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

/** Every part with its own progress bar. The project's % is made of these. Tap one to see only its board. */
function PartsBar({ project, tasks, shown, onPick }: { project: Project; tasks: Task[]; shown: string | null; onPick: (id: string | null) => void }) {
  const states = project.features.map((f) => {
    const p = progress(tasks.filter((t) => t.featureId === f.id));
    return { f, p, done: p.total > 0 && p.done === p.total };
  });
  const currentId = states.find((s) => !s.done)?.f.id;
  return (
    <div className="thin-scroll -mx-1 mb-5 grid auto-cols-[minmax(86px,1fr)] grid-flow-col gap-1.5 overflow-x-auto px-1 pb-2 pt-1">
      {states.map(({ f, p, done }) => {
        const on = shown === f.id;
        return (
          <button
            key={f.id}
            onClick={() => onPick(on ? null : f.id)}
            aria-pressed={on}
            title={`${f.title}: ${p.done} of ${p.total} done`}
            className={`min-w-0 rounded-[var(--radius-sm)] px-1 pb-1 pt-1 text-left transition-colors hover:bg-hover ${on ? "bg-accent-soft" : ""}`}
          >
            <span className={`mb-1.5 block h-[6px] overflow-hidden rounded-full bg-sunken ${on ? "ring-2 ring-accent ring-offset-1 ring-offset-canvas" : ""}`}>
              <span className="block h-full rounded-full bg-[#23824f]" style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} />
            </span>
            <span className={`line-clamp-2 block text-[11.5px] leading-[14px] ${on || f.id === currentId ? "font-semibold text-ink" : done ? "text-[#23824f]" : "text-muted"}`}>{f.title}</span>
          </button>
        );
      })}
    </div>
  );
}

type NotesTab = "part" | "all" | "claude";

/** The project's notes beside its board: the part you're looking at, or all of them. Write one at the bottom. */
function ProjectNotes({
  project,
  part,
  doing,
  writeTask,
  onPickWrite,
  onFull,
  onFold,
}: {
  project: Project;
  part: string | null;
  doing: Task[];
  writeTask?: Task;
  onPickWrite: (id: string) => void;
  onFull: () => void;
  onFold?: () => void;
}) {
  const state = useAppState();
  const { notes } = useNotes();
  const mine = useMemo(() => filterNotes(notes, { project: project.id }), [notes, project.id]);
  const [picked, setPicked] = useState<NotesTab>("part");
  const tab: NotesTab = picked === "part" && !part ? "all" : picked;
  const shown = tab === "part" ? filterNotes(mine, { part }) : tab === "claude" ? filterNotes(mine, { fromClaude: true }) : mine;
  const partTitle = part ? project.features.find((f) => f.id === part)?.title : undefined;
  const fromClaude = filterNotes(mine, { fromClaude: true }).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line px-4 pt-4">
        <div className="flex items-center gap-1.5">
          <h2 className="flex-1 text-[15px] font-semibold">Notes on this project</h2>
          <button onClick={onFull} className="rounded-[var(--radius-sm)] border border-line p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Open the notes full size" title="Open the notes full size">
            <Icon name="expand" size={14} />
          </button>
          {onFold && (
            <button onClick={onFold} className="rounded-[var(--radius-sm)] border border-line p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Fold the notes away" title="Fold the notes away">
              <Icon name="fold" size={14} />
            </button>
          )}
        </div>
        <nav className="mt-2.5 flex gap-4">
          {([
            ...(part ? [{ value: "part", label: "This part" }] : []),
            { value: "all", label: `All ${mine.length || ""}` },
            { value: "claude", label: `From Claude ${fromClaude || ""}` },
          ] as { value: NotesTab; label: string }[]).map((t) => (
            <button
              key={t.value}
              onClick={() => setPicked(t.value)}
              className={`-mb-px border-b-2 pb-2 text-[13px] font-medium ${tab === t.value ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
            >
              {t.label.trim()}
            </button>
          ))}
        </nav>
      </div>
      <div className="thin-scroll max-h-[520px] flex-1 overflow-y-auto px-4 lg:max-h-none">
        {tab === "all" ? (
          <OrderedNotes notes={mine} tasks={state.tasks} compact empty="No notes on this project yet." />
        ) : (
          <NoteFeed notes={shown} compact empty={tab === "part" && partTitle ? `Nothing on ${partTitle} yet.` : "No notes on this project yet."} />
        )}
      </div>
      <p className="px-4 pb-2 pt-1 text-[11.5px] leading-snug text-muted">
        {project.folder ? (
          <>
            Also written to <b className="font-semibold text-ink-2">notes/</b> in {project.folder.split(/[\\/]/).filter(Boolean).pop()}, so Claude in Cursor reads them.
          </>
        ) : (
          "Give the project a folder (edit it) and its notes get written into it for Cursor."
        )}
      </p>
      <div className="px-3 pb-3">
        {doing.length > 0 && (
          <div className="mb-2 rounded-[var(--radius-md)] bg-sunken px-3 py-2">
            <p className="text-[11.5px] font-medium text-muted">{doing.length > 1 ? "In Doing. Your note goes under:" : "Writing under"}</p>
            {doing.length === 1 ? (
              <p className="mt-0.5 text-[14px] font-semibold leading-snug">{doing[0].title}</p>
            ) : (
              <div className="mt-1 flex flex-col gap-1">
                {doing.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => onPickWrite(t.id)}
                    className={`rounded-[var(--radius-sm)] px-2 py-1 text-left text-[13px] leading-snug ${t.id === writeTask?.id ? "bg-accent-soft font-semibold text-ink" : "text-ink-2 hover:bg-hover"}`}
                  >
                    {t.title}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <NoteComposer
          key={`${project.id}:${part ?? ""}`}
          compact
          defaults={{ project_id: project.id, part_id: part, space_id: project.listId }}
          linkTask={writeTask}
          types={["note", "session"]}
          placeholder={partTitle ? `Note on ${partTitle}...` : "Note on this project..."}
        />
      </div>
    </div>
  );
}

type NotesOrder = "newest" | "number" | "done";

/**
 * All of a project's notes, in the order picked: newest first, or under their task like headers in a build log,
 * by step number (AW 1.1, 1.2, 2.1...) or in the order you did them (the first note on each task). Remembered.
 */
function OrderedNotes({ notes, tasks, compact = false, empty }: { notes: Note[]; tasks: Task[]; compact?: boolean; empty: string }) {
  const [order, setOrder] = usePref<NotesOrder>("notesOrder", "newest");
  return (
    <div>
      <div className="mt-2 flex flex-wrap gap-1 text-[12px]">
        {([
          ["newest", "Newest first"],
          ["number", "1, 2, 3"],
          ["done", "Order I did them"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            onClick={() => setOrder(value)}
            className={`rounded-full border px-2.5 py-[3px] font-medium ${order === value ? "border-ink bg-ink text-canvas" : "border-line-strong text-ink-2 hover:bg-hover"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {order === "newest" ? <NoteFeed notes={notes} compact={compact} empty={empty} /> : <ByTask notes={notes} tasks={tasks} order={order} compact={compact} empty={empty} />}
    </div>
  );
}

/** Notes grouped under their task, sorted by step number or by when each task got its first note. No task last. */
function ByTask({ notes, tasks, order, compact, empty }: { notes: Note[]; tasks: Task[]; order: "number" | "done"; compact: boolean; empty: string }) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const groups = new Map<string, Note[]>();
  for (const n of notes) {
    const key = n.task_id && byId.has(n.task_id) ? n.task_id : "";
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const title = (key: string) => (key ? byId.get(key)!.title : "Not about one task");
  const first = (key: string) => groups.get(key)!.reduce((m, n) => (n.created_at < m ? n.created_at : m), "9999");
  const byNumber = (a: string, b: string) => (taskCode(title(a)) ?? title(a)).localeCompare(taskCode(title(b)) ?? title(b), undefined, { numeric: true });
  const keys = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : order === "number" ? byNumber(a, b) : first(a) < first(b) ? -1 : 1));
  if (!notes.length) return <div className="py-8 text-center text-[13.5px] text-muted">{empty}</div>;
  return (
    <div className="pb-2">
      {keys.map((key) => (
        <section key={key || "none"} className="mt-4 first:mt-2">
          <h3 className="border-b border-line pb-1 text-[14px] font-semibold leading-snug">{title(key)}</h3>
          {[...groups.get(key)!].reverse().map((n) => (
            <NotePost key={n.id} note={n} compact={compact} />
          ))}
        </section>
      ))}
    </div>
  );
}

type FullShow = "all" | "session" | "claude" | `part:${string}`;

/** The notes opened out: pick by kind or by part, read them at full size, and see how they land in the repo. */
function ProjectNotesFull({ project, linkTask, onBack, onMenu }: { project: Project; linkTask?: Task; onBack: () => void; onMenu: () => void }) {
  const state = useAppState();
  const { notes } = useNotes();
  const mine = useMemo(() => filterNotes(notes, { project: project.id }), [notes, project.id]);
  const [show, setShow] = useState<FullShow>("all");
  const part = show.startsWith("part:") ? show.slice(5) || null : undefined;
  const shown =
    show === "all"
      ? mine
      : show === "session"
        ? filterNotes(mine, { types: ["session"], author: "me" })
        : show === "claude"
          ? filterNotes(mine, { fromClaude: true })
          : filterNotes(mine, { part: part ?? null });
  const count = (f: Parameters<typeof filterNotes>[1]) => filterNotes(mine, f).length;
  const folderName = project.folder?.split(/[\\/]/).filter(Boolean).pop();

  const row = (value: FullShow, label: string, n: number) => (
    <button
      key={value}
      onClick={() => setShow(value)}
      className={`flex h-[30px] w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-left text-[13px] ${show === value ? "bg-accent-soft font-medium text-ink" : "text-ink-2 hover:bg-hover"}`}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-[12px] tabular-nums text-muted">{n}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1">
      <nav className="thin-scroll hidden w-[240px] shrink-0 overflow-y-auto border-r border-line px-3 py-5 md:block">
        <p className="px-1 text-[12px] text-muted">{project.name}</p>
        <h1 className="font-display px-1 text-[20px] font-semibold">Notes</h1>
        <button onClick={onBack} className="mb-4 mt-2.5 rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-[12px] font-medium text-ink-2 hover:bg-hover">
          Back to the board
        </button>
        <p className="mb-1 px-1 text-[12px] font-medium text-muted">Show</p>
        {row("all", "All notes", mine.length)}
        {row("session", "Your sessions", count({ types: ["session"], author: "me" }))}
        {row("claude", "From Claude", count({ fromClaude: true }))}
        <p className="mb-1 mt-4 px-1 text-[12px] font-medium text-muted">By part</p>
        {project.features.map((f) => row(`part:${f.id}`, f.title, count({ part: f.id })))}
        {row("part:", "Not in a part", count({ part: null }))}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-line px-4 py-3 md:hidden">
          <button onClick={onBack} className="rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-[12px] font-medium">Back</button>
          <h1 className="flex-1 truncate text-[16px] font-semibold">Notes: {project.name}</h1>
          <button onClick={onMenu} className="rounded-[var(--radius-sm)] p-1.5 text-muted" aria-label="Menu">
            <Icon name="menu" />
          </button>
        </header>
        <div className="thin-scroll flex-1 overflow-y-auto px-4 md:px-8">
          <div className="mx-auto max-w-[760px]">
            {show === "all" ? <OrderedNotes notes={mine} tasks={state.tasks} empty="No notes here yet." /> : <NoteFeed notes={shown} empty="No notes here yet." />}
          </div>
        </div>
        <div className="px-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] pt-1 md:px-8 md:pb-5">
          <NoteComposer
            className="mx-auto max-w-[760px]"
            defaults={{ project_id: project.id, part_id: part ?? null, space_id: project.listId }}
            linkTask={linkTask}
            types={["note", "session"]}
          />
        </div>
      </div>

      <aside className="thin-scroll hidden w-[330px] shrink-0 overflow-y-auto border-l border-line bg-surface px-5 py-5 xl:block">
        <h3 className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">In your repo</h3>
        {project.folder ? (
          <>
            <p className="text-[13px] leading-relaxed text-muted">
              Your laptop writes every note on this project into <b className="text-ink-2">notes/</b> in {folderName}, a minute or two after you post it. You never write anything twice, and Claude in Cursor reads them before it starts. The folder is kept out of GitHub, so your sessions stay private.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-[var(--radius-md)] bg-sunken px-3 py-2.5 font-mono text-[11.5px] leading-[18px] text-ink">
              {[
                `${folderName}/`,
                "└ notes/",
                "  ├ README.md",
                "  ├ decisions.md",
                ...project.features.map((f) => `  ├ ${slug(f.title)}.md`),
                "  ├ general.md",
                "  └ images/",
              ].join("\n")}
            </pre>
          </>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted">
            Set this project&apos;s folder (edit the project) and every note gets written into notes/ there, so Claude in Cursor reads them.
          </p>
        )}
      </aside>
    </div>
  );
}

const isWeb = (url: string) => /^https?:\/\//i.test(url) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(url);

/** Folders, repos and pages that belong to the project. Web links open; folder paths copy. */
function Links({ project }: { project: Project }) {
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const links = project.links ?? [];
  const save = () => {
    if (!url.trim()) return;
    addProjectLink(project.id, label.trim() || url.trim(), url.trim());
    setLabel("");
    setUrl("");
    setAdding(false);
  };
  return (
    <section className="rounded-[var(--radius-lg)] border border-line bg-surface px-4 py-3.5">
      <h2 className="mb-2 flex items-center justify-between text-[13px] font-medium text-muted">
        Files and links
        {!adding && (
          <button onClick={() => setAdding(true)} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="Add a link">
            <Icon name="plus" size={14} />
          </button>
        )}
      </h2>
      {links.length === 0 && !adding && <p className="text-[12.5px] text-muted">The repo on GitHub, docs, the live site. (The project&apos;s own folder is set when you edit the project.)</p>}
      <ul>
        {links.map((l) => (
          <li key={l.id} className="group flex items-center gap-2 py-1">
            <Icon name={isWeb(l.url) ? "globe" : "folder"} size={14} className="shrink-0 text-muted" />
            {isWeb(l.url) ? (
              <a href={/^https?:/i.test(l.url) ? l.url : `https://${l.url}`} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-[13px] text-ink hover:text-accent">{l.label}</a>
            ) : (
              <button onClick={() => navigator.clipboard?.writeText(l.url)} title={`Copy ${l.url}`} className="min-w-0 flex-1 truncate text-left text-[13px] text-ink hover:text-accent">{l.label}</button>
            )}
            <button onClick={() => deleteProjectLink(project.id, l.id)} className="p-0.5 text-muted opacity-0 hover:text-ink group-hover:opacity-100" aria-label={`Remove ${l.label}`}>
              <Icon name="x" size={12} />
            </button>
          </li>
        ))}
      </ul>
      {adding && (
        <form
          className="mt-1.5 flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input className={inputClass} autoFocus placeholder="Link or folder, e.g. C:/dev/adventureworks-erp" value={url} onChange={(e) => setUrl(e.target.value)} />
          <input className={inputClass} placeholder="Name (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <div className="flex justify-end gap-1.5">
            <button type="button" className={ghostButton} onClick={() => setAdding(false)}>Cancel</button>
            <button type="submit" className={primaryButton} disabled={!url.trim()}>Add</button>
          </div>
        </form>
      )}
    </section>
  );
}

const byImportance = (a: Task, b: Task) =>
  b.priority - a.priority || ((a.day ?? a.deadline ?? "9999") < (b.day ?? b.deadline ?? "9999") ? -1 : 1) || (a.createdAt < b.createdAt ? -1 : 1);

const DONE_SHOWN = 8;

/** To do, Doing, Done. Drag between columns, or tap the dots to move a card on a phone. */
function Board({ tasks, parts, onStarted }: { tasks: Task[]; parts: Map<string, Feature>; onStarted?: (id: string) => void }) {
  const [over, setOver] = useState<Column | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [allDone, setAllDone] = useState(false);

  const move = (id: string, to: Column) => {
    const t = tasks.find((x) => x.id === id);
    if (t && columnOf(t) !== to) {
      updateTask(id, moveToColumn(t, to));
      if (to === "doing") onStarted?.(id);
    }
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

/** "Waiting on Nestor · 41 days", "Waiting on Logo approved", "Needs your yes". */
function waitingLabel(t: Task, tasks: Task[], today: string): string {
  const w = t.waiting!;
  if (w.on === "me") return "Needs your yes";
  if (w.on === "task") {
    const b = w.taskId ? tasks.find((x) => x.id === w.taskId) : undefined;
    return `After ${b ? b.title : "another task"}`;
  }
  const who = `Waiting on ${w.who?.trim() || "someone"}`;
  const days = waitedText(w, today);
  return days === "since today" ? who : `${who} · ${days}`;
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
  const state = useAppState();
  const done = task.status === "done";
  const when = whenText(task);
  const overdue = !done && ((task.day ?? task.deadline) ?? "9999") < todayYmd();
  const waiting = !done && task.waiting ? waitingLabel(task, state.tasks, todayYmd()) : null;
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
          {(part || when || task.kind === "fixed" || waiting) && (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
              {part && <span className="rounded-[4px] bg-sunken px-1.5 py-px text-ink-2">{part.title}</span>}
              {waiting && <span className="pl-wait">{waiting}</span>}
              {when && <span className={overdue && !waiting ? "text-danger" : ""}>{when}</span>}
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
  const allTasks = useAppState().tasks;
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
              {t.waiting && <span className="pl-wait shrink-0">{waitingLabel(t, allTasks, todayYmd())}</span>}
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
      ? { clientId: existing.clientId, name: existing.name, notes: existing.notes, status: existing.status, start: existing.start, due: existing.due, listId: existing.listId, features: existing.features, method: existing.method ?? "kanban", color: existing.color, folder: existing.folder }
      : { clientId: clientId ?? null, name: "", notes: "", status: "active", start: todayYmd(), due: null, listId: clientId ? defaultList : null, features: [], method: "kanban" },
  );
  const clients = state.clients ?? [];
  // A project is either for a client (pick which) or your own. Never "no client".
  const [forClient, setForClient] = useState(() => !!(existing?.clientId ?? clientId));
  const [partText, setPartText] = useState("");
  const set = (patch: Partial<ProjectForm>) => setForm((f) => ({ ...f, ...patch }));
  if (projectId && !existing) return null;

  const addPart = () => {
    if (!partText.trim()) return;
    set({ features: [...form.features, { id: uid(), title: partText.trim() }] });
    setPartText("");
  };

  const canSave = !!form.name.trim() && (!forClient || !!form.clientId);
  const save = () => {
    if (!canSave) return;
    const saved = saveProject({ ...form, clientId: forClient ? form.clientId : null, name: form.name.trim(), features: form.features.filter((f) => f.title.trim()), id: existing?.id });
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
      <button className={primaryButton} onClick={save} disabled={!canSave}>{existing ? "Save" : "Create project"}</button>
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
        <Field label="Who is it for?">
          <Segmented
            className="w-full"
            value={forClient ? "client" : "personal"}
            onChange={(v) => {
              setForClient(v === "client");
              if (v === "client" && !form.clientId && clients.length === 1) set({ clientId: clients[0].id });
            }}
            options={[
              { value: "client", label: "A client" },
              { value: "personal", label: "Personal project" },
            ]}
          />
          {forClient &&
            (clients.length ? (
              <select className={`${inputClass} mt-2`} value={form.clientId ?? ""} onChange={(e) => set({ clientId: e.target.value || null })}>
                <option value="" disabled>Choose the client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.business ? `${c.business}${c.name ? ` (${c.name})` : ""}` : c.name}</option>
                ))}
              </select>
            ) : (
              <p className="mt-2 text-[12.5px] text-muted">No clients yet. Add one from the Projects panel first.</p>
            ))}
        </Field>
        <Field
          label="How will you run it?"
          hint={
            form.method === "stages"
              ? "Steps in order, each needs the one before. The parts below are the stages."
              : form.method === "list"
                ? "A few to-dos, nothing more."
                : "To do, doing, done. Good for ongoing work."
          }
        >
          <Segmented
            className="w-full"
            value={form.method ?? "kanban"}
            onChange={(method) => set({ method })}
            options={(["kanban", "stages", "list"] as ProjectMethod[]).map((m) => ({ value: m, label: METHOD_NAMES[m] }))}
          />
        </Field>
        <Field label="Colour" hint="Its dot in the sidebar, on Priorities and on Home.">
          <div className="flex flex-wrap gap-2">
            {PROJECT_COLORS.map((c) => {
              const shown = form.color ?? (existing ? projectColor(existing, state.projects ?? []) : projectColor({ id: "new", createdAt: "9999" } as Project, [...(state.projects ?? []), { id: "new", createdAt: "9999" } as Project]));
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => set({ color: c })}
                  aria-label={`Colour ${c}`}
                  aria-pressed={shown === c}
                  className={`h-7 w-7 rounded-full transition-transform ${shown === c ? "scale-110 ring-2 ring-ink ring-offset-2 ring-offset-surface" : "hover:scale-105"}`}
                  style={{ background: c }}
                />
              );
            })}
          </div>
        </Field>
        <Field label="Folder on your laptop" hint="Optional. Its notes get written into notes/ in this folder, so Claude in Cursor reads them.">
          <input className={inputClass} placeholder="C:\dev\adventureworks-erp" value={form.folder ?? ""} onChange={(e) => set({ folder: e.target.value.trim() || undefined })} />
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

        <Field
          label={form.method === "stages" ? "Stages" : "Parts"}
          hint={form.method === "stages" ? "The steps, in order. Each to-do sits in one." : "What they're getting, e.g. Website, Booking, Emails. Each to-do can sit in one, and each shows its own progress."}
        >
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
