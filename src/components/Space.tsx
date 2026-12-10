"use client";

import { useState } from "react";
import { useAppState } from "@/lib/store";
import { fmtDay, fmtTime, todayYmd } from "@/lib/dates";
import { noteTarget } from "@/lib/home";
import { filterNotes, useNotes, type NoteFilter } from "@/lib/notes";
import { progress, projectColor, projectTasks, sortProjects } from "@/lib/projects";
import { chipParent, childrenOf, findSection, sectionLabel, sectionPath, spacePlace, withInside } from "@/lib/spaces";
import type { ViewId } from "@/lib/types";
import { Icon } from "./Icon";
import { BrainView } from "./Brain";
import { NoteComposer, NoteFeed } from "./Notes";
import { TaskList } from "./TaskList";
import { useNow, usePref, useUI } from "./ui";

type Tab = "all" | "session" | "claude" | "pictures" | "todos" | "brain";

const TABS: { value: Tab; label: string; filter: Omit<NoteFilter, "space"> }[] = [
  { value: "all", label: "Everything", filter: {} },
  { value: "session", label: "Sessions", filter: { types: ["session", "day"] } },
  // Decisions, evidence and agent notes: Claude and the agents write these, you don't.
  { value: "claude", label: "From Claude", filter: { fromClaude: true } },
  { value: "pictures", label: "Pictures", filter: { withPictures: true } },
];
/** Tabs this space used to have, kept in your saved pick from before 10 Dec 2026. */
const OLD_TABS: Record<string, Tab> = { decision: "claude", evidence: "claude" };

/**
 * A space: what a list became. A feed where you (and Claude, and later agents) write how sessions went,
 * decisions and evidence. The list's to-dos are still here, one tab across.
 */
export function SpaceView({ listId, sectionId = null, onMenu, onPick }: { listId: string; sectionId?: string | null; onMenu: () => void; onPick: (v: ViewId) => void }) {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const { notes, waiting, status } = useNotes();
  const [savedTab, setSavedTab] = usePref<Tab>(`spaceTab`, "all");
  // The Brain tab lasts while you're in this space: opening a space from the sidebar shows its notes, not the picture.
  const [brainOf, setBrainOf] = useState<string | null>(null);
  const kept = OLD_TABS[savedTab] ?? savedTab;
  const tab: Tab = brainOf === listId ? "brain" : kept === "brain" ? "all" : kept;
  const setTab = (t: Tab) => {
    if (t === "brain") setBrainOf(listId);
    else {
      setBrainOf(null);
      setSavedTab(t);
    }
  };
  const list = state.lists.find((l) => l.id === listId);
  // A section that's been removed falls back to the whole space.
  const section = findSection(list, sectionId)?.id ?? null;
  const path = sectionPath(list, section);
  const chipsFrom = chipParent(list, section);
  const chips = childrenOf(list, chipsFrom);
  const name = path.length ? path[path.length - 1].name : list?.name ?? "";

  // The space's notes, or a section's and the sections inside it. The React compiler memoizes this.
  const mine = filterNotes(notes, { space: listId, sections: section ? withInside(list, section) : undefined });
  const shown = tab === "todos" || tab === "brain" ? [] : filterNotes(mine, TABS.find((t) => t.value === tab)!.filter);
  const todoCount = state.tasks.filter((t) => t.listId === listId && t.status === "todo" && !t.routineId).length;
  // Only offer to link the block on now when it belongs to this space.
  const onNow = noteTarget(state, now);
  const target = onNow && onNow.listId === listId ? onNow : undefined;

  const projects = sortProjects(state.projects ?? []).filter((p) => p.listId === listId && p.status !== "done");
  const events = state.tasks
    .filter((t) => t.listId === listId && t.status === "todo" && t.kind === "fixed" && !t.routineId && t.day && t.day >= today)
    .sort((a, b) => ((a.day ?? "") + (a.time ?? "") < (b.day ?? "") + (b.time ?? "") ? -1 : 1))
    .slice(0, 3);
  // What the notes here talk about most: the tasks and parts they're linked to.
  const talked = (() => {
    const counts = new Map<string, { label: string; n: number; go: () => void }>();
    for (const n of mine) {
      const task = n.task_id ? state.tasks.find((t) => t.id === n.task_id) : undefined;
      const project = n.project_id ? (state.projects ?? []).find((p) => p.id === n.project_id) : undefined;
      const part = project && n.part_id ? project.features.find((f) => f.id === n.part_id) : undefined;
      const key = task?.id ?? part?.id;
      if (!key) continue;
      const label = task?.title ?? part!.title;
      const go = () => (task ? ui.openEdit(task.id) : ui.go(`project:${project!.id}/${part!.id}`));
      counts.set(key, { label, n: (counts.get(key)?.n ?? 0) + 1, go });
    }
    return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  })();

  if (!list) return null;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-line px-4 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pt-6">
          {path.length > 0 && (
            <nav className="mb-1.5 flex min-w-0 items-center gap-1 text-[12.5px] text-muted" aria-label="Where you are">
              {[{ id: null as string | null, name: list.name }, ...path.slice(0, -1)].map((p) => (
                <span key={p.id ?? "top"} className="flex min-w-0 items-center gap-1">
                  <button onClick={() => ui.go(spacePlace(listId, p.id))} className="truncate hover:text-ink">
                    {p.name}
                  </button>
                  <span aria-hidden>›</span>
                </span>
              ))}
            </nav>
          )}
          <div className="flex items-center gap-2.5">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: list.color }} />
            <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[24px]">{name}</h1>
            <button onClick={() => ui.openList(list.id)} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Edit space">
              <Icon name="edit" size={16} />
            </button>
            <button onClick={onMenu} className="-mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Menu">
              <Icon name="menu" />
            </button>
          </div>
          <p className="mt-1.5 text-[13.5px] text-muted">
            How sessions went, decisions and what you found. You and Claude write here, and later the agents.
            {waiting > 0 && status !== "local" && <span className="ml-2 font-medium text-warn">{waiting} waiting to upload</span>}
          </p>
          {chips.length > 0 && tab !== "brain" && (
            <div className="thin-scroll -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="group" aria-label="Sections">
              {[{ id: chipsFrom, name: chipsFrom ? `All of ${findSection(list, chipsFrom)!.name}` : "All", inside: 0 }, ...chips.map((c) => ({ id: c.id as string | null, name: c.name, inside: childrenOf(list, c.id).length }))].map((c) => {
                const on = c.id === section;
                return (
                  <button
                    key={c.id ?? "all"}
                    onClick={() => ui.go(spacePlace(listId, c.id))}
                    aria-pressed={on}
                    className={`flex shrink-0 items-center gap-1 rounded-full border px-3 py-[4px] text-[12.5px] transition-colors ${
                      on ? "border-accent bg-accent-soft font-medium text-accent" : "border-line-strong text-ink-2 hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {c.name}
                    {c.inside > 0 && <Icon name="right" size={11} className="text-muted" />}
                  </button>
                );
              })}
            </div>
          )}
          <nav className="thin-scroll -mb-px mt-3 flex gap-5 overflow-x-auto">
            {[...TABS.map((t) => ({ value: t.value, label: t.label })), { value: "todos" as Tab, label: `To-dos${todoCount ? ` ${todoCount}` : ""}` }, { value: "brain" as Tab, label: "Brain" }].map((t) => (
              <button
                key={t.value}
                onClick={() => setTab(t.value)}
                aria-current={tab === t.value ? "page" : undefined}
                className={`shrink-0 border-b-2 pb-2.5 text-[13.5px] font-medium transition-colors ${tab === t.value ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </header>

        {tab === "brain" ? (
          <BrainView key={listId} space={listId} section={section} />
        ) : tab === "todos" ? (
          <TaskList key={`list:${listId}`} view={`list:${listId}`} onMenu={onMenu} onPick={onPick} embedded />
        ) : (
          <>
            <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-4 md:px-8">
              <div className="mx-auto max-w-[820px]">
                {status === "loading" && !mine.length ? (
                  <p className="py-8 text-center text-[13.5px] text-muted">Loading notes...</p>
                ) : (
                  <NoteFeed
                    notes={shown}
                    where={(n) => sectionLabel(list, n.section_id, section)}
                    empty={
                      tab === "all" ? (
                        <>
                          Nothing written in {name} yet.
                          <br />
                          After a session, say how it went in the box below.
                        </>
                      ) : tab === "claude" ? (
                        "Nothing from Claude or the agents here yet."
                      ) : (
                        "Nothing here yet."
                      )
                    }
                  />
                )}
              </div>
            </div>
            <div className="px-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] pt-1 md:px-8 md:pb-5">
              <NoteComposer
                key={`${listId}/${section ?? ""}`}
                className="mx-auto max-w-[820px]"
                defaults={{ space_id: listId, section_id: section }}
                linkTask={target}
              />
            </div>
          </>
        )}
      </div>

      <aside className={`thin-scroll hidden w-[300px] shrink-0 overflow-y-auto border-l border-line bg-surface px-5 py-6 ${tab === "brain" ? "" : "xl:block"}`}>
        <h3 className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">In this space</h3>
        {projects.length === 0 && events.length === 0 && <p className="text-[13px] text-muted">No projects or appointments here.</p>}
        <ul>
          {projects.map((p) => (
            <li key={p.id} className="border-t border-line first:border-t-0">
              <button onClick={() => ui.go(`project:${p.id}`)} className="flex w-full items-center gap-2.5 py-2 text-left text-[13px] hover:text-accent">
                <span className="h-[9px] w-[9px] shrink-0 rounded-[3px]" style={{ background: projectColor(p, state.projects ?? []) }} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="text-[12px] tabular-nums text-muted">{progress(projectTasks(state, p.id)).pct}%</span>
              </button>
            </li>
          ))}
          {events.map((t) => (
            <li key={t.id} className="border-t border-line first:border-t-0">
              <button onClick={() => ui.openEdit(t.id)} className="flex w-full items-center gap-2.5 py-2 text-left text-[13px] hover:text-accent">
                <Icon name="calendar" size={14} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <span className="shrink-0 text-[12px] text-muted">
                  {fmtDay(t.day!)}
                  {t.time ? ` ${fmtTime(t.time)}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>

        <h3 className="mb-2 mt-6 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">Agents here</h3>
        <div className="flex items-center gap-2.5 text-[13px]">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[rgba(108,79,208,0.12)] text-[11px] font-semibold text-[#6c4fd0]">C</span>
          Claude
          <span className="ml-auto text-[12px] text-muted">writes up your notes</span>
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-muted">More agents join later, each with its own job, and post here the same way.</p>

        {talked.length > 0 && (
          <>
            <h3 className="mb-2 mt-6 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">Talked about most</h3>
            <ul>
              {talked.map((t) => (
                <li key={t.label}>
                  <button onClick={t.go} className="flex w-full items-center gap-2 py-1.5 text-left text-[13px] hover:text-accent">
                    <span className="min-w-0 flex-1 truncate">{t.label}</span>
                    <span className="text-[12px] tabular-nums text-muted">{t.n}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
