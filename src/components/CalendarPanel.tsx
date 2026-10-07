"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Draggable } from "@fullcalendar/interaction";
import { useAppState } from "@/lib/store";
import { addDays, fmtDay, fmtDuration, parseYmd, todayYmd, ymd } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { Icon } from "./Icon";
import { INBOX_COLOR, PRIORITY_COLORS, useUI } from "./ui";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Small month on the calendar's side panel. Tap a day to jump the big calendar there. */
export function MiniMonth({ selected, onPick }: { selected: string; onPick: (day: string) => void }) {
  const state = useAppState();
  const today = todayYmd();
  const [shownRaw, setShown] = useState<string | null>(null);
  const shown = shownRaw ?? selected.slice(0, 7);

  const busy = useMemo(() => {
    const s = new Set<string>();
    for (const t of state.tasks) if (t.status === "todo" && t.day) s.add(t.day);
    return s;
  }, [state.tasks]);

  const first = parseYmd(`${shown}-01`);
  const startOffset = (first.getDay() + 6) % 7; // weeks start Monday
  const gridStart = addDays(`${shown}-01`, -startOffset);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  const move = (n: number) => {
    const d = new Date(first.getFullYear(), first.getMonth() + n, 1);
    setShown(ymd(d).slice(0, 7));
  };

  return (
    <div className="px-4 pt-1">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-display text-[13.5px] font-semibold">
          {MONTHS[first.getMonth()]} <span className="font-normal text-muted">{first.getFullYear()}</span>
        </span>
        <span className="flex">
          <button onClick={() => move(-1)} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="Previous month">
            <Icon name="left" size={15} />
          </button>
          <button onClick={() => move(1)} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="Next month">
            <Icon name="right" size={15} />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center text-[10.5px] font-medium text-muted">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} className="pb-1">{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-[12px]">
        {days.map((d) => {
          const inMonth = d.slice(0, 7) === shown;
          const isToday = d === today;
          const isSel = d === selected;
          return (
            <button
              key={d}
              onClick={() => {
                setShown(null);
                onPick(d);
              }}
              className={`relative mx-auto flex h-[26px] w-[26px] items-center justify-center rounded-full tabular-nums transition-colors duration-150 ${
                isToday
                  ? "bg-accent font-semibold text-accent-ink"
                  : isSel
                    ? "bg-accent-soft font-semibold text-accent"
                    : inMonth
                      ? "text-ink-2 hover:bg-hover"
                      : "text-muted/60 hover:bg-hover"
              }`}
            >
              {parseYmd(d).getDate()}
              {busy.has(d) && !isToday && <span className="absolute bottom-[2px] h-[3px] w-[3px] rounded-full bg-muted" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Open tasks that don't have a time yet. Drag them onto the calendar (long-press on touch). */
export function UnscheduledList({ layout }: { layout: "column" | "strip" }) {
  const state = useAppState();
  const ui = useUI();
  const ref = useRef<HTMLDivElement>(null);
  const today = todayYmd();

  const tasks = useMemo(
    () =>
      state.tasks
        .filter((t) => t.status === "todo" && !t.time)
        .sort((a, b) => {
          const da = a.day ?? a.deadline ?? "9999";
          const db = b.day ?? b.deadline ?? "9999";
          const ta = da <= today ? 0 : 1;
          const tb = db <= today ? 0 : 1;
          if (ta !== tb) return ta - tb;
          if (a.priority !== b.priority) return b.priority - a.priority;
          return da < db ? -1 : da > db ? 1 : 0;
        }),
    [state.tasks, today],
  );

  useEffect(() => {
    if (!ref.current) return;
    const draggable = new Draggable(ref.current, {
      itemSelector: "[data-drag-id]",
      longPressDelay: 250,
      eventData: (el) => ({
        title: el.dataset.title,
        duration: { minutes: Number(el.dataset.duration) },
        create: false,
      }),
    });
    return () => draggable.destroy();
  }, []);

  const colorOf = (t: Task) => state.lists.find((l) => l.id === t.listId)?.color ?? INBOX_COLOR;
  const meta = (t: Task) =>
    [t.day ? fmtDay(t.day) : t.deadline ? `Due ${fmtDay(t.deadline)}` : null, fmtDuration(t.duration)].filter(Boolean).join(" · ");

  return (
    <div
      ref={ref}
      className={
        layout === "strip"
          ? "thin-scroll flex gap-2 overflow-x-auto px-4 pb-3"
          : "thin-scroll flex flex-col gap-px overflow-y-auto px-3 pb-4"
      }
    >
      {tasks.length === 0 && <p className="px-1.5 py-1 text-[12.5px] text-muted">Everything has a time.</p>}
      {tasks.map((t) => (
        <div
          key={t.id}
          data-drag-id={t.id}
          data-title={t.title}
          data-duration={t.duration}
          onClick={() => ui.openEdit(t.id)}
          className={`group flex cursor-grab select-none items-start gap-2.5 rounded-[var(--radius-sm)] transition-colors duration-150 active:cursor-grabbing ${
            layout === "strip" ? "w-48 shrink-0 border border-line bg-surface px-2.5 py-2" : "px-2 py-[7px] hover:bg-hover"
          }`}
        >
          <span className="mt-[5px] h-[9px] w-[3px] shrink-0 rounded-full" style={{ background: colorOf(t) }} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] text-ink">
              {t.priority === 3 && <span className="mr-1" style={{ color: PRIORITY_COLORS[3] }}>!</span>}
              {t.title}
            </div>
            <div className="text-[11.5px] text-muted">{meta(t)}</div>
          </div>
          {layout === "column" && <Icon name="grip" size={14} className="mt-1 shrink-0 text-muted opacity-0 group-hover:opacity-100" />}
        </div>
      ))}
    </div>
  );
}

export function CalendarPanel({ selected, onPick }: { selected: string; onPick: (day: string) => void }) {
  return (
    <div className="flex h-full flex-col">
      <MiniMonth selected={selected} onPick={onPick} />
      <div className="mx-4 mb-2 mt-5 flex items-baseline justify-between border-t border-line pt-4">
        <span className="font-display text-[13.5px] font-semibold">No time yet</span>
        <span className="text-[11.5px] text-muted">drag onto the calendar</span>
      </div>
      <UnscheduledList layout="column" />
    </div>
  );
}
