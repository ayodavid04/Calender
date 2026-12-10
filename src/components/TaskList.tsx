"use client";

import { waitedText } from "@/lib/waiting";
import { useMemo, useState } from "react";
import { deleteMany, moveLater, setStatusMany, toggleDone, useAppState } from "@/lib/store";
import { addDays, fmtDay, fmtDuration, fmtTime, parseYmd, toDate, todayYmd } from "@/lib/dates";
import { buildGroups, isOverdue, viewTitle } from "@/lib/views";
import type { List, Project, Task, ViewId } from "@/lib/types";
import { Icon } from "./Icon";
import { QuickAdd } from "./QuickAdd";
import { INBOX_COLOR, PRIORITY_COLORS, useNow, usePref, useUI, type Draft } from "./ui";

function defaultsFor(view: ViewId, today: string): Draft {
  if (view === "today") return { day: today };
  if (view === "tomorrow") return { day: addDays(today, 1) };
  if (view.startsWith("list:")) return { listId: view.slice(5) };
  if (view === "events") return { kind: "fixed" };
  if (view.startsWith("tag:")) return { tags: [view.slice(4)] };
  return {};
}

const TABS: { value: ViewId; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "next7", label: "Next 7 Days" },
  { value: "closed", label: "Completed" },
];

/** `embedded`: inside a space's To-dos tab, which already shows the name, so no title here. */
export function TaskList({ view, onMenu, onPick, embedded = false }: { view: ViewId; onMenu: () => void; onPick: (v: ViewId) => void; embedded?: boolean }) {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const groups = useMemo(() => buildGroups(view, state, today), [view, state, today]);
  const listsById = useMemo(() => new Map(state.lists.map((l) => [l.id, l])), [state.lists]);
  const projectsById = useMemo(() => new Map((state.projects ?? []).map((p) => [p.id, p])), [state.projects]);
  const currentList = view.startsWith("list:") ? listsById.get(view.slice(5)) : undefined;
  const [folded, setFolded] = usePref<string[]>("foldedGroups", []);
  const total = groups.reduce((n, g) => n + g.tasks.length, 0);

  const toggle = (key: string) => setFolded(folded.includes(key) ? folded.filter((k) => k !== key) : [...folded, key]);

  // Select several to tick off or delete at once.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const allIds = groups.flatMap((g) => g.tasks.map((t) => t.id));
  const pickRow = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <header className={`mx-auto flex w-full max-w-[840px] items-center gap-2.5 px-4 md:px-10 ${embedded ? "pb-1 pt-2" : "pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:pb-4 md:pt-7"}`}>
        {!embedded && (
          <button onClick={onMenu} className="order-last -mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Lists">
            <Icon name="menu" />
          </button>
        )}
        {embedded && <span className="flex-1" />}
        {!embedded && <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">
          {currentList && <span className="mr-2.5 inline-block h-2.5 w-2.5 -translate-y-[3px] rounded-full" style={{ background: currentList.color }} />}
          {viewTitle(view, state)}
          {total > 0 && view !== "closed" && <span className="ml-2.5 text-[15px] font-normal text-muted tabular-nums">{total}</span>}
        </h1>}
        {total > 0 && (
          <button
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            className={`rounded-[var(--radius-sm)] px-2 py-1.5 text-[13px] font-medium ${selecting ? "text-accent" : "text-muted hover:bg-hover hover:text-ink"}`}
          >
            {selecting ? "Cancel" : "Select"}
          </button>
        )}
        {currentList && (
          <button onClick={() => ui.openList(currentList.id)} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Edit list">
            <Icon name="edit" size={16} />
          </button>
        )}
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-10 md:pb-10">
        <div className="mx-auto max-w-[760px]">
          {TABS.some((t) => t.value === view) && (
            <div className="mb-5 flex gap-5 border-b border-line">
              {TABS.map((t) => (
                <button
                  key={t.value}
                  onClick={() => onPick(t.value)}
                  aria-current={view === t.value ? "page" : undefined}
                  className={`-mb-px border-b-2 pb-2 text-[13.5px] font-medium transition-colors ${
                    view === t.value ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
          {(view === "today" || view === "next7") && <Countdowns today={today} />}

          {view !== "closed" && (
            <div className="mb-6">
              <QuickAdd key={view} defaults={defaultsFor(view, today)} />
            </div>
          )}

          {groups.length === 0 && (
            <div className="mt-20 text-center">
              <p className="font-display text-[15px] font-medium text-ink-2">{view === "closed" ? "Nothing finished yet" : "All clear"}</p>
              <p className="mt-1 text-[13px] text-muted">{view === "closed" ? "Ticked-off tasks show up here." : "Add something above when it comes to mind."}</p>
            </div>
          )}

          {groups.map((g) => {
            const isFolded = folded.includes(g.key);
            return (
              <section key={g.key} className="mb-5">
                <button
                  onClick={() => toggle(g.key)}
                  className="group mb-0.5 flex w-full items-center gap-1.5 py-1 text-left"
                  aria-expanded={!isFolded}
                >
                  <Icon name={isFolded ? "right" : "down"} size={13} className="text-muted" />
                  <span className={`text-[13px] font-semibold ${g.tone === "danger" ? "text-danger" : "text-ink"}`}>{g.label}</span>
                  <span className="text-[12px] text-muted tabular-nums">{g.tasks.length}</span>
                </button>
                {!isFolded && (
                  <ul>
                    {g.tasks.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        list={t.listId ? listsById.get(t.listId) : undefined}
                        project={t.projectId ? projectsById.get(t.projectId) : undefined}
                        showList={!currentList}
                        today={today}
                        now={now}
                        selecting={selecting}
                        selected={selected.includes(t.id)}
                        onPick={() => pickRow(t.id)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>

      {selecting && (
        <div className="anim-sheet fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-1 rounded-[var(--radius-lg)] bg-ink px-3 py-2 text-canvas shadow-[var(--shadow-float)] md:absolute md:inset-x-auto md:bottom-6 md:left-1/2 md:-translate-x-1/2">
          <span className="px-2 text-[13px] font-semibold tabular-nums">{selected.length} selected</span>
          <button
            onClick={() => setSelected(selected.length === allIds.length ? [] : allIds)}
            className="rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] text-canvas/75 hover:bg-canvas/10 hover:text-canvas"
          >
            {selected.length === allIds.length ? "None" : "All"}
          </button>
          <div className="flex-1 md:w-4 md:flex-none" />
          <button
            disabled={!selected.length}
            onClick={() => {
              setStatusMany(selected, view === "closed" ? "todo" : "done");
              stopSelecting();
            }}
            className="rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium hover:bg-canvas/10"
          >
            {view === "closed" ? "Reopen" : "Done"}
          </button>
          <button
            disabled={!selected.length}
            onClick={() => {
              if (confirm(`Delete ${selected.length} item${selected.length === 1 ? "" : "s"}? Routine slots are skipped rather than deleted.`)) {
                deleteMany(selected);
                stopSelecting();
              }
            }}
            className="rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium text-[#ff9a85] hover:bg-canvas/10"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

function TaskRow({
  task,
  list,
  project,
  showList,
  today,
  now,
  selecting,
  selected,
  onPick,
}: {
  task: Task;
  list?: List;
  project?: Project;
  showList: boolean;
  today: string;
  now: number;
  selecting: boolean;
  selected: boolean;
  onPick: () => void;
}) {
  const ui = useUI();
  const closed = task.status !== "todo";
  const overdue = isOverdue(task, today);
  const missed =
    !closed && task.kind === "flexible" && !!task.day && !!task.time && toDate(task.day, task.time).getTime() + task.duration * 60000 < now;

  const dateText = task.day ? `${fmtDay(task.day)}${task.time ? `, ${fmtTime(task.time)}` : ""}` : task.deadline ? `Due ${fmtDay(task.deadline)}` : "";
  const dateTone = closed ? "text-muted" : overdue ? "text-danger" : (task.day ?? task.deadline) === today ? "text-accent" : "text-muted";

  return (
    <li className="group relative">
      <div className="flex items-center gap-3 rounded-[var(--radius-sm)] px-1.5 py-[9px] transition-colors duration-150 hover:bg-hover">
        {selecting ? (
          <button
            onClick={onPick}
            className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors ${selected ? "border-accent bg-accent text-accent-ink" : "border-line-strong"}`}
            aria-label={selected ? "Unselect" : "Select"}
            aria-pressed={selected}
          >
            {selected && <Icon name="check" size={11} />}
          </button>
        ) : (
        <button
          onClick={() => toggleDone(task.id)}
          className="flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px] transition-colors duration-200"
          style={{
            borderColor: closed ? "var(--line-strong)" : PRIORITY_COLORS[task.priority],
            background: task.status === "done" ? "var(--line-strong)" : task.priority && !closed ? `color-mix(in srgb, ${PRIORITY_COLORS[task.priority]} 8%, transparent)` : undefined,
          }}
          aria-label={task.status === "done" ? "Mark not done" : "Mark done"}
        >
          {task.status === "done" && <Icon name="check" size={11} className="text-surface" />}
          {task.status === "wont" && <Icon name="x" size={11} className="text-muted" />}
        </button>
        )}

        <button onClick={() => (selecting ? onPick() : ui.openEdit(task.id))} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={`min-w-0 flex-1 truncate text-[14px] ${closed ? "text-muted line-through decoration-line-strong" : "text-ink"}`}>
            {task.title}
            {task.kind === "fixed" && <Icon name="lock" size={11} className="ml-1.5 inline -translate-y-px text-muted" />}
            {task.notes && <Icon name="note" size={11} className="ml-1.5 inline -translate-y-px text-muted" />}
          </span>
          <span className="hidden shrink-0 items-center gap-2 sm:flex">
            {task.issue && !closed && <span className="text-[12px] font-medium text-danger">Doesn&apos;t fit</span>}
            {task.waiting && !closed && (
              <span className="pl-wait">
                {task.waiting.on === "me" ? "Needs your yes" : task.waiting.on === "task" ? "Waiting on a task" : `Waiting on ${task.waiting.who?.trim() || "someone"}${waitedText(task.waiting, today) === "since today" ? "" : ` · ${waitedText(task.waiting, today)}`}`}
              </span>
            )}
            {project && (
              <span className="flex items-center gap-1 text-[12px] text-ink-2">
                <Icon name="briefcase" size={11} className="text-muted" />
                {project.name}
              </span>
            )}
            {task.tags.map((tag) => (
              <span key={tag} className="rounded-[4px] bg-sunken px-1.5 py-px text-[11.5px] text-ink-2">
                {tag}
              </span>
            ))}
            {showList && (
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <span className="h-[7px] w-[7px] rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
                {list?.name ?? "Inbox"}
              </span>
            )}
          </span>
          <span className={`shrink-0 text-[12px] tabular-nums ${dateTone}`}>
            {dateText}
            {task.time && <span className="ml-1 text-muted">· {fmtDuration(task.duration)}</span>}
          </span>
        </button>

        {missed && !selecting && (
          <button
            onClick={() => moveLater(task.id)}
            className="shrink-0 rounded-[var(--radius-sm)] border border-line px-2 py-[3px] text-[12px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:bg-surface hover:text-ink"
            title="Move it to the next free slot"
          >
            Didn&apos;t do it
          </button>
        )}
      </div>
      <div className="pointer-events-none absolute bottom-0 left-[38px] right-1.5 h-px bg-line group-last:hidden" />
    </li>
  );
}

/** Things you're counting down to, soonest first. */
function Countdowns({ today }: { today: string }) {
  const state = useAppState();
  const ui = useUI();
  const items = state.tasks
    .filter((t) => t.countdown && t.status === "todo" && t.day && t.day >= today)
    .sort((a, b) => (a.day! < b.day! ? -1 : 1));
  if (!items.length) return null;
  const daysTo = (day: string) => Math.round((parseYmd(day).getTime() - parseYmd(today).getTime()) / 86400000);
  return (
    <div className="thin-scroll -mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
      {items.map((t) => {
        const d = daysTo(t.day!);
        return (
          <button
            key={t.id}
            onClick={() => ui.openEdit(t.id)}
            className="flex min-w-[150px] shrink-0 flex-col items-start rounded-[var(--radius-md)] border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:border-line-strong"
          >
            <span className="font-display text-[22px] font-semibold leading-none tabular-nums text-ink">
              {d === 0 ? "Today" : d}
              {d > 0 && <span className="ml-1 text-[12px] font-medium text-muted">{d === 1 ? "day" : "days"}</span>}
            </span>
            <span className="mt-1.5 max-w-[180px] truncate text-[12.5px] text-ink-2">{t.title}</span>
          </button>
        );
      })}
    </div>
  );
}
