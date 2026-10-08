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
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">Eisenhower matrix</h1>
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

      {/* The classic grid: urgent across the top, important down the side. */}
      <div className="grid min-h-0 flex-1 grid-cols-[18px_1fr_1fr] grid-rows-[auto_1fr_1fr] gap-1.5 px-3 pb-[calc(5rem+env(safe-area-inset-bottom))] md:grid-cols-[24px_1fr_1fr] md:gap-3 md:px-8 md:pb-6">
        <span />
        <AxisLabel>Urgent</AxisLabel>
        <AxisLabel>Not urgent</AxisLabel>
        {(["do", "plan", "quick", "later"] as Box[]).map((id, i) => {
          const b = BOXES.find((x) => x.id === id)!;
          return [
            ...(i % 2 === 0 ? [<AxisLabel key={`axis-${id}`} side>{i === 0 ? "Important" : "Not important"}</AxisLabel>] : []),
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
                const dropped = e.dataTransfer.getData("text/plain");
                if (dropped) move(dropped, b.id);
              }}
              className={`flex min-h-0 min-w-0 flex-col rounded-[var(--radius-md)] border bg-surface transition-colors md:rounded-[var(--radius-lg)] ${
                dragOver === b.id ? "border-accent" : "border-line"
              }`}
              style={{ background: `color-mix(in srgb, ${BOX_TONE[b.id]} 5%, var(--surface))` }}
            >
              <div className="flex items-baseline gap-1.5 px-2.5 pb-1 pt-2.5 md:gap-2 md:px-4 md:pb-2 md:pt-3.5">
                <span className="h-2 w-2 shrink-0 -translate-y-px rounded-full" style={{ background: BOX_TONE[b.id] }} />
                <h2 className="font-display truncate text-[13.5px] font-semibold md:text-[15px]">{b.title}</h2>
                <span className="text-[12px] text-muted tabular-nums">{boxes[b.id].length || ""}</span>
                <span className="ml-auto hidden text-[12px] text-muted md:inline">{b.hint}</span>
              </div>
              <ul className="thin-scroll min-h-0 flex-1 overflow-y-auto px-1 pb-1.5 md:px-2 md:pb-2">
                {boxes[b.id].length === 0 && <li className="px-1.5 pb-2 pt-1 text-[12.5px] text-muted md:px-2 md:text-[13px]">Nothing here.</li>}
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
            </section>,
          ];
        })}
      </div>
    </div>
  );
}

function AxisLabel({ children, side = false }: { children: React.ReactNode; side?: boolean }) {
  return (
    <span
      className={`flex items-center justify-center text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted md:text-[11px] ${side ? "[writing-mode:vertical-rl] rotate-180" : "pb-0.5"}`}
    >
      {children}
    </span>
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
  const when = task.day
    ? task.day === today
      ? task.time ? fmtTime(task.time) : "Today"
      : `${fmtDay(task.day)}${task.time ? `, ${fmtTime(task.time)}` : ""}`
    : task.deadline ? `Due ${fmtDay(task.deadline)}` : "";
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="rounded-[var(--radius-sm)]"
    >
      <div className="flex items-start gap-2 rounded-[var(--radius-sm)] px-1.5 py-[6px] hover:bg-hover md:items-center md:gap-2.5 md:px-2 md:py-[7px]">
        <button
          onClick={() => toggleDone(task.id)}
          className="mt-px h-[15px] w-[15px] shrink-0 rounded-[4px] border-[1.5px] md:mt-0 md:h-[16px] md:w-[16px]"
          style={{ borderColor: PRIORITY_COLORS[task.priority] }}
          aria-label="Mark done"
        />
        <button onClick={() => ui.openEdit(task.id)} className="flex min-w-0 flex-1 flex-col text-left">
          <span className="line-clamp-2 text-[12.5px] leading-snug text-ink md:line-clamp-1 md:text-[13.5px]">
            {task.title}
            {task.routineId && <Icon name="repeat" size={10} className="ml-1.5 inline -translate-y-px text-muted" />}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-muted md:text-[11.5px]">
            <span className="h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
            <span className="hidden md:inline">{list?.name ?? "Inbox"}</span>
            {when && <span className="truncate"><span className="hidden md:inline">· </span>{when}</span>}
          </span>
        </button>
        <button
          onClick={onMoveMenu}
          className={`-mr-1 shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors md:mr-0 md:p-1.5 ${moving ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover hover:text-ink"}`}
          aria-label="Move to another box"
          aria-expanded={moving}
        >
          <Icon name="grip" size={14} />
        </button>
      </div>
      {moving && (
        <div className="flex flex-wrap gap-1 px-1.5 pb-2 md:gap-1.5 md:px-2 md:pl-[34px]">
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
