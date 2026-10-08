"use client";

import { useMemo, useState } from "react";
import { toggleDone, updateTask, useAppState } from "@/lib/store";
import { fmtDay, fmtTime, todayYmd } from "@/lib/dates";
import { BOXES, buildMatrix, moveToBox, type Box } from "@/lib/matrix";
import type { List, Task } from "@/lib/types";
import { Icon } from "./Icon";
import { INBOX_COLOR, PRIORITY_COLORS, useNow, usePref, useUI } from "./ui";

const BOX_TONE: Record<Box, string> = {
  do: "var(--danger)",
  plan: "var(--accent)",
  quick: "var(--warn)",
  later: "var(--muted)",
};

/** Eisenhower matrix: sorts itself from priority and dates; drag (or tap the arrows) to overrule it. */
export function MatrixView({ onMenu }: { onMenu: () => void }) {
  const state = useAppState();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const [listFilter, setListFilter] = usePref<string | null>("matrixList", null);
  const filter = listFilter && state.lists.some((l) => l.id === listFilter) ? listFilter : null;
  const boxes = useMemo(() => buildMatrix(state, today, filter), [state, today, filter]);
  const lists = useMemo(() => new Map(state.lists.map((l) => [l.id, l])), [state.lists]);
  const [dragOver, setDragOver] = useState<Box | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const move = (id: string, box: Box) => {
    const t = state.tasks.find((x) => x.id === id);
    if (t) updateTask(id, moveToBox(t, box, today));
    setMoving(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex w-full items-center gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pb-4 md:pt-7">
        <button onClick={onMenu} className="order-last -mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Lists">
          <Icon name="menu" />
        </button>
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">Priorities</h1>
      </header>

      <div className="thin-scroll flex gap-1.5 overflow-x-auto px-4 pb-3 md:px-8">
        <Chip on={!filter} onClick={() => setListFilter(null)}>All lists</Chip>
        {[...state.lists].sort((a, b) => a.order - b.order).map((l) => (
          <Chip key={l.id} on={filter === l.id} onClick={() => setListFilter(l.id)}>
            <span className="h-[7px] w-[7px] rounded-full" style={{ background: l.color }} />
            {l.name}
          </Chip>
        ))}
      </div>

      <div className="thin-scroll grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-y-auto px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:grid-cols-2 md:grid-rows-2 md:overflow-hidden md:px-8 md:pb-6">
        {BOXES.map((b) => (
          <section
            key={b.id}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(b.id);
            }}
            onDragLeave={() => setDragOver((d) => (d === b.id ? null : d))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const id = e.dataTransfer.getData("text/plain");
              if (id) move(id, b.id);
            }}
            className={`flex flex-col rounded-[var(--radius-lg)] border bg-surface transition-colors md:min-h-0 ${
              dragOver === b.id ? "border-accent" : "border-line"
            }`}
          >
            <div className="flex items-baseline gap-2 px-4 pb-2 pt-3.5">
              <span className="h-2 w-2 -translate-y-px rounded-full" style={{ background: BOX_TONE[b.id] }} />
              <h2 className="font-display text-[15px] font-semibold">{b.title}</h2>
              <span className="text-[12.5px] text-muted tabular-nums">{boxes[b.id].length || ""}</span>
              <span className="ml-auto text-[12px] text-muted">{b.hint}</span>
            </div>
            <ul className="thin-scroll px-2 pb-2 md:min-h-0 md:flex-1 md:overflow-y-auto">
              {boxes[b.id].length === 0 && <li className="px-2 pb-3 pt-1 text-[13px] text-muted">Nothing here.</li>}
              {boxes[b.id].map((t) => (
                <Row
                  key={t.id}
                  task={t}
                  list={t.listId ? lists.get(t.listId) : undefined}
                  today={today}
                  box={b.id}
                  moving={moving === t.id}
                  onMoveMenu={() => setMoving(moving === t.id ? null : t.id)}
                  onMove={(to) => move(t.id, to)}
                />
              ))}
            </ul>
          </section>
        ))}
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

function Row({
  task,
  list,
  today,
  box,
  moving,
  onMoveMenu,
  onMove,
}: {
  task: Task;
  list?: List;
  today: string;
  box: Box;
  moving: boolean;
  onMoveMenu: () => void;
  onMove: (to: Box) => void;
}) {
  const ui = useUI();
  const when = task.day ? `${task.day === today ? "Today" : fmtDay(task.day)}${task.time ? `, ${fmtTime(task.time)}` : ""}` : task.deadline ? `Due ${fmtDay(task.deadline)}` : "";
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="rounded-[var(--radius-sm)]"
    >
      <div className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2 py-[7px] hover:bg-hover">
        <button
          onClick={() => toggleDone(task.id)}
          className="h-[16px] w-[16px] shrink-0 rounded-[4px] border-[1.5px]"
          style={{ borderColor: PRIORITY_COLORS[task.priority] }}
          aria-label="Mark done"
        />
        <button onClick={() => ui.openEdit(task.id)} className="flex min-w-0 flex-1 flex-col text-left">
          <span className="truncate text-[13.5px] text-ink">
            {task.title}
            {task.routineId && <Icon name="repeat" size={10} className="ml-1.5 inline -translate-y-px text-muted" />}
          </span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-muted">
            <span className="h-[6px] w-[6px] rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
            {list?.name ?? "Inbox"}
            {when && <span>· {when}</span>}
          </span>
        </button>
        <button
          onClick={onMoveMenu}
          className={`shrink-0 rounded-[var(--radius-sm)] p-1.5 transition-colors ${moving ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover hover:text-ink"}`}
          aria-label="Move to another box"
          aria-expanded={moving}
        >
          <Icon name="grip" size={14} />
        </button>
      </div>
      {moving && (
        <div className="flex flex-wrap gap-1.5 px-2 pb-2 pl-[34px]">
          {BOXES.filter((b) => b.id !== box).map((b) => (
            <button
              key={b.id}
              onClick={() => onMove(b.id)}
              className="flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-[4px] text-[12.5px] font-medium text-ink-2 hover:text-ink"
            >
              <span className="h-[6px] w-[6px] rounded-full" style={{ background: BOX_TONE[b.id] }} />
              {b.title}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}
