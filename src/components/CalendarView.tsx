"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, { Draggable, type DateClickArg, type DropArg, type EventResizeDoneArg } from "@fullcalendar/interaction";
import enGbLocale from "@fullcalendar/core/locales/en-gb";
import type { DateSelectArg, DatesSetArg, EventClickArg, EventContentArg, EventDropArg, EventInput } from "@fullcalendar/core";
import { placed, updateTask, useAppState } from "@/lib/store";
import { fmtDay, fmtDuration, hm, toDate, todayYmd, ymd } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { Icon } from "./Icon";
import { INBOX_COLOR, PRIORITY_COLORS, usePref, useUI } from "./ui";

type CalView = "timeGridDay" | "timeGridWeek" | "dayGridMonth";
const VIEWS: { id: CalView; label: string }[] = [
  { id: "timeGridDay", label: "Day" },
  { id: "timeGridWeek", label: "Week" },
  { id: "dayGridMonth", label: "Month" },
];

const TIME_FORMAT = { hour: "numeric", minute: "2-digit", hour12: true, meridiem: "short", omitZeroMinute: true } as const;

export function CalendarView({ onMenu }: { onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const calRef = useRef<FullCalendar>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastSelect = useRef(0);
  const [calView, setCalView] = usePref<CalView>("calView", "timeGridDay");
  const [showPanel, setShowPanel] = usePref("showUnscheduled", true);
  const [title, setTitle] = useState("");
  const [scrollTime] = useState(() => `${String(Math.max(0, new Date().getHours() - 1)).padStart(2, "0")}:00:00`);

  const colorOf = (t: Task) => state.lists.find((l) => l.id === t.listId)?.color ?? INBOX_COLOR;

  const events = useMemo<EventInput[]>(() => {
    const out: EventInput[] = [];
    for (const t of state.tasks) {
      if (t.status === "wont") continue;
      const color = state.lists.find((l) => l.id === t.listId)?.color ?? INBOX_COLOR;
      const done = t.status === "done";
      const classNames = [t.kind === "fixed" ? "ev-fixed" : "ev-flex", done ? "ev-done" : "", t.issue && !done ? "ev-issue" : ""];
      const base = {
        id: t.id,
        title: t.title,
        backgroundColor: t.kind === "fixed" ? color : `color-mix(in srgb, ${color} 18%, var(--surface))`,
        borderColor: color,
        textColor: t.kind === "fixed" ? "#fff" : "var(--text)",
        editable: !done,
        classNames,
        extendedProps: { kind: t.kind },
      };
      if (t.day && t.time) {
        const start = toDate(t.day, t.time);
        out.push({ ...base, start, end: new Date(start.getTime() + t.duration * 60000), allDay: false });
      } else if (t.day) {
        out.push({ ...base, start: t.day, allDay: true });
      } else if (t.deadline) {
        out.push({ ...base, title: `Due: ${t.title}`, start: t.deadline, allDay: true, classNames: [...classNames, "ev-deadline"] });
      }
    }
    return out;
  }, [state.tasks, state.lists]);

  const unscheduled = useMemo(() => {
    const today = todayYmd();
    return state.tasks
      .filter((t) => t.status === "todo" && !t.time)
      .sort((a, b) => {
        const da = a.day ?? a.deadline ?? "9999";
        const db = b.day ?? b.deadline ?? "9999";
        const ta = da <= today ? 0 : 1;
        const tb = db <= today ? 0 : 1;
        if (ta !== tb) return ta - tb;
        if (a.priority !== b.priority) return b.priority - a.priority;
        return da < db ? -1 : da > db ? 1 : 0;
      });
  }, [state.tasks]);

  // Lets tasks in the "No time yet" panel be dragged onto the calendar (long-press on touch).
  useEffect(() => {
    if (!showPanel || !panelRef.current) return;
    const draggable = new Draggable(panelRef.current, {
      itemSelector: "[data-drag-id]",
      longPressDelay: 250,
      eventData: (el) => ({
        title: el.dataset.title,
        duration: { minutes: Number(el.dataset.duration) },
        create: false,
      }),
    });
    return () => draggable.destroy();
  }, [showPanel]);

  const api = () => calRef.current?.getApi();

  const moveTo = (id: string, start: Date, allDay: boolean, end?: Date | null) => {
    if (allDay) {
      updateTask(id, { day: ymd(start), time: null });
      return;
    }
    const patch: Partial<Task> = { day: ymd(start), time: hm(start) };
    if (end) patch.duration = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60000));
    updateTask(id, patch);
    placed(id);
  };

  const onDrop = (arg: EventDropArg) => {
    const { event, oldEvent } = arg;
    // Keep the task's length when it moves between the all-day row and the time grid.
    const keepLength = oldEvent.allDay !== event.allDay;
    moveTo(event.id, event.start!, event.allDay, keepLength ? null : event.end);
  };

  const onResize = (arg: EventResizeDoneArg) => moveTo(arg.event.id, arg.event.start!, arg.event.allDay, arg.event.end);

  const onExternalDrop = (arg: DropArg) => {
    const id = arg.draggedEl.dataset.dragId;
    if (id) moveTo(id, arg.date, arg.allDay);
  };

  const onSelect = (arg: DateSelectArg) => {
    lastSelect.current = Date.now();
    api()?.unselect();
    if (arg.allDay) {
      ui.openNew({ day: ymd(arg.start) });
    } else {
      const minutes = Math.round((arg.end.getTime() - arg.start.getTime()) / 60000);
      ui.openNew({ day: ymd(arg.start), time: hm(arg.start), duration: Math.max(30, minutes) });
    }
  };

  // Taps on touch screens don't trigger a selection, so they come through here instead.
  const onDateClick = (arg: DateClickArg) => {
    setTimeout(() => {
      if (Date.now() - lastSelect.current < 400) return;
      ui.openNew(arg.allDay ? { day: ymd(arg.date) } : { day: ymd(arg.date), time: hm(arg.date), duration: 30 });
    }, 0);
  };

  const onEventClick = (arg: EventClickArg) => ui.openEdit(arg.event.id);

  const onDatesSet = (arg: DatesSetArg) => {
    setTitle(arg.view.title);
    if (arg.view.type !== calView) setCalView(arg.view.type as CalView);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-5 md:pt-4">
        <button onClick={onMenu} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 md:hidden" aria-label="Lists">
          <Icon name="menu" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{title}</h1>
        <div className="order-last flex w-full items-center gap-2 md:order-none md:w-auto">
          <div className="flex items-center rounded-lg border border-line bg-surface">
            <button onClick={() => api()?.prev()} className="p-1.5 text-muted hover:text-ink" aria-label="Previous">
              <Icon name="left" />
            </button>
            <button onClick={() => api()?.today()} className="px-2 text-sm font-medium">Today</button>
            <button onClick={() => api()?.next()} className="p-1.5 text-muted hover:text-ink" aria-label="Next">
              <Icon name="right" />
            </button>
          </div>
          <div className="flex rounded-lg bg-surface-2 p-0.5 text-sm">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                onClick={() => api()?.changeView(v.id)}
                className={`rounded-md px-2.5 py-1 font-medium ${calView === v.id ? "bg-surface shadow-sm" : "text-muted"}`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="flex-1 md:hidden" />
          <button
            onClick={() => setShowPanel(!showPanel)}
            className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm ${showPanel ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2"}`}
            title="Tasks with no time yet"
          >
            <Icon name="tray" size={16} />
            <span>{unscheduled.length}</span>
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="min-h-0 min-w-0 flex-1 px-1 pb-20 md:px-3 md:pb-3">
          <FullCalendar
            ref={calRef}
            plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
            locale={enGbLocale}
            initialView={calView}
            headerToolbar={false}
            height="100%"
            firstDay={1}
            nowIndicator
            allDayText="All day"
            slotDuration="00:30:00"
            snapDuration="00:15:00"
            scrollTime={scrollTime}
            scrollTimeReset={false}
            slotLabelFormat={{ hour: "numeric", hour12: true, meridiem: "short" }}
            eventTimeFormat={TIME_FORMAT}
            dayHeaderFormat={calView === "timeGridWeek" ? { weekday: "short", day: "numeric" } : { weekday: "short" }}
            views={{
              timeGridDay: { titleFormat: { weekday: "long", day: "numeric", month: "long" } },
              timeGridWeek: { titleFormat: { day: "numeric", month: "short" } },
              dayGridMonth: { titleFormat: { month: "long", year: "numeric" } },
            }}
            dayMaxEvents={3}
            editable
            selectable
            selectMirror
            droppable
            eventLongPressDelay={300}
            selectLongPressDelay={400}
            events={events}
            eventDrop={onDrop}
            eventResize={onResize}
            drop={onExternalDrop}
            select={onSelect}
            dateClick={onDateClick}
            eventClick={onEventClick}
            datesSet={onDatesSet}
            eventContent={renderEvent}
          />
        </div>

        {showPanel && (
          <aside className="order-first border-b border-line md:order-none md:w-64 md:border-b-0 md:border-l">
            <div className="hidden px-4 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-muted md:block">
              No time yet <span className="font-normal normal-case tracking-normal">· drag onto the calendar</span>
            </div>
            <div ref={panelRef} className="flex gap-2 overflow-x-auto px-3 py-2 md:max-h-full md:flex-col md:overflow-y-auto md:overflow-x-visible">
              {unscheduled.length === 0 && <p className="px-1 py-1 text-xs text-muted">Everything has a time.</p>}
              {unscheduled.map((t) => (
                <div
                  key={t.id}
                  data-drag-id={t.id}
                  data-title={t.title}
                  data-duration={t.duration}
                  onClick={() => ui.openEdit(t.id)}
                  className="w-44 shrink-0 cursor-grab select-none rounded-lg border border-line bg-surface px-2.5 py-1.5 md:w-auto"
                  style={{ borderLeft: `3px solid ${colorOf(t)}` }}
                >
                  <div className="truncate text-sm" style={t.priority ? { color: PRIORITY_COLORS[t.priority] } : undefined}>
                    {t.title}
                  </div>
                  <div className="text-xs text-muted">
                    {[t.day ? fmtDay(t.day) : t.deadline ? `Due ${fmtDay(t.deadline)}` : null, fmtDuration(t.duration)]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function renderEvent(arg: EventContentArg) {
  const fixed = arg.event.extendedProps.kind === "fixed";
  return (
    <div className="fc-ev">
      <div className="fc-ev-title">
        {fixed && <Icon name="lock" size={10} className="mr-1 inline -translate-y-px" />}
        {arg.event.title}
      </div>
      {arg.timeText && !arg.event.allDay && <div className="fc-ev-time">{arg.timeText}</div>}
    </div>
  );
}
