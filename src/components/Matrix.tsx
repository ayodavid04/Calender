"use client";

import { useMemo, useState } from "react";
import { findTime, toggleDone, updateTask, useAppState } from "@/lib/store";
import { fmtDay, fmtDuration, fmtTime, todayYmd } from "@/lib/dates";
import { oldBlockIds, scheduleBlockIds } from "@/lib/home";
import { BOXES, buildMatrix, moveToBox, type Box } from "@/lib/matrix";
import type { Task } from "@/lib/types";
import { Icon } from "./Icon";
import { INBOX_COLOR, useNow, useUI } from "./ui";

const BOX_TONE: Record<Box, string> = {
  do: "var(--danger)",
  plan: "var(--accent)",
  quick: "var(--warn)",
  later: "var(--muted)",
};

const TITLES: Record<Box, { title: string; hint: string }> = {
  do: { title: "Do now", hint: "urgent and important" },
  plan: { title: "Plan it", hint: "important, not urgent" },
  quick: { title: "Quick, or hand off", hint: "urgent, not important" },
  later: { title: "Later, or drop it", hint: "neither" },
};

const SHOWN = 6;

/** Priorities: the Eisenhower boxes as cards. Drag a card to another box; Done clears it, Plan finds it a time. */
export function MatrixView() {
  const state = useAppState();
  const now = useNow();
  const today = todayYmd(new Date(now));
  // Old blocks, routine slots and repeating sessions are schedule, not priorities.
  const old = useMemo(() => new Set([...oldBlockIds(state, today), ...scheduleBlockIds(state)]), [state, today]);
  const boxes = useMemo(() => {
    const all = buildMatrix(state, today);
    for (const b of Object.keys(all) as Box[]) all[b] = all[b].filter((t) => !old.has(t.id));
    return all;
  }, [state, today, old]);
  const [dragOver, setDragOver] = useState<Box | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const move = (id: string, box: Box) => {
    const t = state.tasks.find((x) => x.id === id);
    if (t) updateTask(id, moveToBox(t, box, today));
    setMoving(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex w-full flex-wrap items-baseline gap-x-4 gap-y-1 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pb-4 md:pt-8">
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[28px]">Priorities</h1>
        <span className="hidden text-[13px] text-muted md:inline">Drag a card to another box. Done clears it, Plan finds it a time.</span>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-3 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-8 md:pb-8">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
          {(["do", "plan", "quick", "later"] as Box[]).map((id) => {
            const b = BOXES.find((x) => x.id === id)!;
            const cards = boxes[id];
            const shown = open[id] ? cards : cards.slice(0, SHOWN);
            return (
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
                className={`flex min-h-[180px] min-w-0 flex-col rounded-[var(--radius-lg)] border p-3 transition-colors md:p-3.5 ${dragOver === b.id ? "border-accent" : "border-line"}`}
                style={{ background: id === "later" ? "var(--panel)" : `color-mix(in srgb, ${BOX_TONE[b.id]} 6%, var(--surface))` }}
              >
                <h2 className="mb-2.5 flex items-baseline gap-2 px-0.5">
                  <span className="font-display text-[15px] font-semibold" style={{ color: id === "later" ? "var(--ink-2)" : BOX_TONE[b.id] }}>
                    {TITLES[id].title}
                  </span>
                  <span className="text-[12px] text-muted">{TITLES[id].hint}</span>
                  <span className="ml-auto text-[12px] tabular-nums text-muted">{cards.length || ""}</span>
                </h2>
                {cards.length === 0 && <p className="px-0.5 text-[12.5px] text-muted">Nothing here. Drag a card in.</p>}
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {shown.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      today={today}
                      box={b.id}
                      moving={moving === t.id}
                      onMoveMenu={() => setMoving(moving === t.id ? null : t.id)}
                      onMove={(to) => move(t.id, to)}
                    />
                  ))}
                </ul>
                {cards.length > SHOWN && (
                  <button onClick={() => setOpen({ ...open, [id]: !open[id] })} className="mt-2 self-start px-0.5 text-[12.5px] font-medium text-muted hover:text-ink">
                    {open[id] ? "Show fewer" : `Show ${cards.length - SHOWN} more`}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TaskCard({
  task,
  today,
  box,
  moving,
  onMoveMenu,
  onMove,
}: {
  task: Task;
  today: string;
  box: Box;
  moving: boolean;
  onMoveMenu: () => void;
  onMove: (to: Box) => void;
}) {
  const ui = useUI();
  const state = useAppState();
  const list = state.lists.find((l) => l.id === task.listId);
  const project = task.projectId ? (state.projects ?? []).find((p) => p.id === task.projectId) : undefined;
  const client = project?.clientId ? (state.clients ?? []).find((c) => c.id === project.clientId) : undefined;
  const due = task.deadline ?? task.day;
  const late = !!due && due < today;
  const when = task.day
    ? `${task.day === today ? "Today" : fmtDay(task.day)}${task.time ? ` ${fmtTime(task.time)}` : ""}`
    : task.deadline
      ? `Due ${fmtDay(task.deadline)}`
      : "";
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="group relative flex flex-col rounded-[var(--radius-md)] border border-line bg-surface py-2.5 pl-3.5 pr-2.5 shadow-[0_1px_2px_rgba(26,22,16,0.05)] transition-shadow hover:shadow-[0_0_0_2px_var(--accent),0_8px_20px_rgba(26,22,16,0.1)]"
    >
      <span className="absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
      <button onClick={() => ui.openEdit(task.id)} className="text-left text-[13.5px] font-medium leading-snug text-ink">
        {task.title}
      </button>
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
        {when && <span className={late ? "font-semibold text-danger" : ""}>{when}</span>}
        {task.duration > 0 && !task.time && <span>{fmtDuration(task.duration)}</span>}
        <span className="truncate">{client?.business || project?.name || list?.name || "Inbox"}</span>
      </span>
      <span className="mt-2 flex items-center gap-1.5 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100">
        <button onClick={() => toggleDone(task.id)} className="rounded-[6px] bg-accent px-2 py-[3px] text-[11.5px] font-semibold text-accent-ink">Done</button>
        <button onClick={() => findTime(task.id)} className="rounded-[6px] bg-sunken px-2 py-[3px] text-[11.5px] font-semibold text-ink-2 hover:text-ink">Plan</button>
        <button
          onClick={onMoveMenu}
          className={`ml-auto rounded-[var(--radius-sm)] p-1 transition-colors ${moving ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover hover:text-ink"}`}
          aria-label="Move to another box"
          aria-expanded={moving}
        >
          <Icon name="grip" size={13} />
        </button>
      </span>
      {moving && (
        <span className="mt-2 flex flex-wrap gap-1">
          {BOXES.filter((b) => b.id !== box).map((b) => (
            <button key={b.id} onClick={() => onMove(b.id)} className="flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-[3px] text-[12px] font-medium text-ink-2 hover:text-ink">
              <span className="h-[6px] w-[6px] rounded-full" style={{ background: BOX_TONE[b.id] }} />
              {TITLES[b.id].title}
            </button>
          ))}
        </span>
      )}
    </li>
  );
}
