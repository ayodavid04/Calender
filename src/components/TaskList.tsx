"use client";

import { useMemo } from "react";
import { moveLater, toggleDone, useAppState } from "@/lib/store";
import { addDays, fmtDay, fmtDuration, fmtTime, toDate, todayYmd } from "@/lib/dates";
import { buildGroups, isOverdue, viewTitle } from "@/lib/views";
import type { List, Task, ViewId } from "@/lib/types";
import { Icon } from "./Icon";
import { QuickAdd } from "./QuickAdd";
import { INBOX_COLOR, PRIORITY_COLORS, useNow, useUI, type Draft } from "./ui";

function defaultsFor(view: ViewId, today: string): Draft {
  if (view === "today") return { day: today };
  if (view === "tomorrow") return { day: addDays(today, 1) };
  if (view.startsWith("list:")) return { listId: view.slice(5) };
  return {};
}

export function TaskList({ view, onMenu }: { view: ViewId; onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const groups = useMemo(() => buildGroups(view, state, today), [view, state, today]);
  const listsById = useMemo(() => new Map(state.lists.map((l) => [l.id, l])), [state.lists]);
  const currentList = view.startsWith("list:") ? listsById.get(view.slice(5)) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-6 md:pt-5">
        <button onClick={onMenu} className="-ml-1 rounded-lg p-1.5 text-muted hover:bg-surface-2 md:hidden" aria-label="Lists">
          <Icon name="menu" />
        </button>
        {currentList && <span className="h-3 w-3 rounded-full" style={{ background: currentList.color }} />}
        <h1 className="flex-1 truncate text-xl font-semibold">{viewTitle(view, state)}</h1>
        {currentList && (
          <button onClick={() => ui.openList(currentList.id)} className="rounded-lg p-1.5 text-muted hover:bg-surface-2" aria-label="Edit list">
            <Icon name="edit" size={16} />
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-28 md:px-6 md:pb-8">
        {view !== "closed" && (
          <div className="mb-4">
            <QuickAdd key={view} defaults={defaultsFor(view, today)} />
          </div>
        )}

        {groups.length === 0 && (
          <p className="mt-16 text-center text-sm text-muted">
            {view === "closed" ? "Nothing completed yet." : "Nothing here. Add something above."}
          </p>
        )}

        {groups.map((g) => (
          <section key={g.key} className="mb-5">
            <h2 className={`mb-1 px-1 text-xs font-semibold uppercase tracking-wide ${g.tone === "danger" ? "text-danger" : "text-muted"}`}>
              {g.label} <span className="font-normal">{g.tasks.length}</span>
            </h2>
            <ul className="overflow-hidden rounded-xl border border-line bg-surface">
              {g.tasks.map((t) => (
                <TaskRow key={t.id} task={t} list={t.listId ? listsById.get(t.listId) : undefined} showList={!currentList} today={today} now={now} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function TaskRow({ task, list, showList, today, now }: { task: Task; list?: List; showList: boolean; today: string; now: number }) {
  const ui = useUI();
  const closed = task.status !== "todo";
  const overdue = isOverdue(task, today);
  const missed =
    !closed && task.kind === "flexible" && !!task.day && !!task.time && toDate(task.day, task.time).getTime() + task.duration * 60000 < now;

  const when: string[] = [];
  if (task.day) when.push(fmtDay(task.day));
  if (task.time) when.push(`${fmtTime(task.time)} · ${fmtDuration(task.duration)}`);

  return (
    <li className="flex items-start gap-3 border-b border-line px-3 py-2.5 last:border-b-0">
      <button
        onClick={() => toggleDone(task.id)}
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2"
        style={{
          borderColor: closed ? "var(--muted)" : PRIORITY_COLORS[task.priority],
          background: task.status === "done" ? "var(--muted)" : undefined,
        }}
        aria-label={task.status === "done" ? "Mark not done" : "Mark done"}
      >
        {task.status === "done" && <Icon name="check" size={13} className="text-surface" />}
        {task.status === "wont" && <Icon name="x" size={13} className="text-muted" />}
      </button>
      <button onClick={() => ui.openEdit(task.id)} className="min-w-0 flex-1 text-left">
        <div className={`truncate ${closed ? "text-muted line-through" : ""}`}>{task.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          {when.length > 0 && <span className={overdue ? "text-danger" : ""}>{when.join(" ")}</span>}
          {task.deadline && <span className={task.deadline < today && !closed ? "text-danger" : ""}>Due {fmtDay(task.deadline)}</span>}
          {task.kind === "fixed" && (
            <span className="flex items-center gap-0.5"><Icon name="lock" size={11} /> Fixed</span>
          )}
          {showList && (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
              {list?.name ?? "Inbox"}
            </span>
          )}
          {task.tags.map((tag) => <span key={tag}>#{tag}</span>)}
          {task.notes && <Icon name="note" size={12} />}
          {task.issue && !closed && <span className="font-medium text-danger">Doesn&apos;t fit</span>}
        </div>
      </button>
      {missed && (
        <button
          onClick={() => moveLater(task.id)}
          className="shrink-0 self-center rounded-lg border border-line px-2 py-1 text-xs font-medium text-ink hover:bg-surface-2"
          title="Move it to the next free slot"
        >
          Didn&apos;t do it
        </button>
      )}
    </li>
  );
}
