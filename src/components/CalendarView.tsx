"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin, { type DateClickArg, type DropArg, type EventResizeDoneArg } from "@fullcalendar/interaction";
import enGbLocale from "@fullcalendar/core/locales/en-gb";
import type { DateSelectArg, DatesSetArg, DayHeaderContentArg, EventClickArg, EventContentArg, EventDropArg, EventInput } from "@fullcalendar/core";
import { placed, updateTask, useAppState } from "@/lib/store";
import { hm, toDate, todayYmd, ymd } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { UnscheduledList } from "./CalendarPanel";
import { Icon } from "./Icon";
import { Segmented } from "./Sheet";
import { INBOX_COLOR, usePref, useUI } from "./ui";

type CalView = "timeGridDay" | "timeGridWeek" | "dayGridMonth" | "listWeek";

const TIME_FORMAT = { hour: "numeric", minute: "2-digit", hour12: true, meridiem: "short", omitZeroMinute: true } as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface Jump {
  day: string;
  n: number;
}

export function CalendarView({
  onMenu,
  jump,
  onShown,
}: {
  onMenu: () => void;
  jump: Jump | null;
  onShown: (day: string) => void;
}) {
  const state = useAppState();
  const ui = useUI();
  const calRef = useRef<FullCalendar>(null);
  const lastSelect = useRef(0);
  const [calView, setCalView] = usePref<CalView>("calView", "timeGridDay");
  const [showStrip, setShowStrip] = useState(false);
  const [title, setTitle] = useState<{ main: string; sub: string }>({ main: "", sub: "" });
  const [showingToday, setShowingToday] = useState(true);
  const [scrollTime] = useState(() => `${String(Math.max(0, new Date().getHours() - 1)).padStart(2, "0")}:00:00`);

  const api = () => calRef.current?.getApi();

  // The mini month on the side panel asks to show a day.
  useEffect(() => {
    if (jump) api()?.gotoDate(jump.day);
  }, [jump]);

  const events = useMemo<EventInput[]>(() => {
    const out: EventInput[] = [];
    for (const t of state.tasks) {
      if (t.status === "wont") continue;
      const color = state.lists.find((l) => l.id === t.listId)?.color ?? INBOX_COLOR;
      const done = t.status === "done";
      const fixed = t.kind === "fixed";
      const classNames = [fixed ? "ev-fixed" : "ev-flex", done ? "ev-done" : "", t.issue && !done ? "ev-issue" : ""];
      const base = {
        id: t.id,
        title: t.title,
        backgroundColor: fixed ? color : `color-mix(in srgb, ${color} 13%, var(--surface))`,
        borderColor: color,
        textColor: fixed ? "#fff" : "var(--ink)",
        editable: !done,
        classNames,
        extendedProps: { kind: t.kind, routine: !!t.routineId },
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

  const unscheduledCount = useMemo(() => state.tasks.filter((t) => t.status === "todo" && !t.time).length, [state.tasks]);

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
    const type = arg.view.type as CalView;
    const start = arg.view.currentStart;
    if (type === "listWeek") {
      const end = new Date(arg.view.currentEnd.getTime() - 86400000);
      setTitle({ main: "Agenda", sub: `${start.getDate()} ${MONTHS[start.getMonth()].slice(0, 3)} to ${end.getDate()} ${MONTHS[end.getMonth()].slice(0, 3)}` });
    } else if (type === "timeGridDay") {
      setTitle({ main: WEEKDAYS[start.getDay()], sub: `${start.getDate()} ${MONTHS[start.getMonth()]}` });
    } else {
      setTitle({ main: MONTHS[start.getMonth()], sub: String(start.getFullYear()) });
    }
    const now = Date.now();
    setShowingToday(start.getTime() <= now && now < arg.view.currentEnd.getTime());
    onShown(ymd(start));
    if (type !== calView) setCalView(type);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-3 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-6 md:pb-4 md:pt-5">
        <button onClick={onMenu} className="-ml-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Lists">
          <Icon name="menu" />
        </button>
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">
          {title.main} <span className="font-normal text-muted">{title.sub}</span>
        </h1>

        <div className="order-last flex w-full items-center gap-2 md:order-none md:w-auto">
          <div className="flex items-center">
            <button onClick={() => api()?.prev()} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Previous">
              <Icon name="left" size={17} />
            </button>
            <button
              onClick={() => api()?.today()}
              className={`rounded-[var(--radius-sm)] px-2.5 py-1 text-[13px] font-medium transition-colors ${showingToday ? "text-muted" : "text-accent hover:bg-accent-soft"}`}
            >
              Today
            </button>
            <button onClick={() => api()?.next()} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Next">
              <Icon name="right" size={17} />
            </button>
          </div>
          <Segmented
            value={calView}
            onChange={(v) => api()?.changeView(v)}
            options={[
              { value: "timeGridDay", label: "Day" },
              { value: "timeGridWeek", label: "Week" },
              { value: "dayGridMonth", label: "Month" },
              { value: "listWeek", label: "Agenda" },
            ]}
          />
          <div className="flex-1 md:hidden" />
          <button
            onClick={() => setShowStrip(!showStrip)}
            className={`flex items-center gap-1.5 rounded-[var(--radius-md)] px-2.5 py-1.5 text-[13px] font-medium md:hidden ${
              showStrip ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover"
            }`}
            aria-pressed={showStrip}
          >
            <Icon name="tray" size={15} />
            {unscheduledCount}
          </button>
        </div>
      </header>

      {showStrip && (
        <div className="md:hidden">
          <UnscheduledList layout="strip" />
        </div>
      )}

      <div className="min-h-0 min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pl-1 pr-2 md:pb-2 md:pl-3 md:pr-5">
        <FullCalendar
          ref={calRef}
          plugins={[timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin]}
          locale={enGbLocale}
          initialView={calView}
          headerToolbar={false}
          height="100%"
          firstDay={1}
          nowIndicator
          allDayText=""
          slotDuration="00:30:00"
          snapDuration="00:15:00"
          scrollTime={scrollTime}
          scrollTimeReset={false}
          slotLabelFormat={{ hour: "numeric", hour12: true, meridiem: "short" }}
          eventTimeFormat={TIME_FORMAT}
          dayHeaderContent={renderDayHeader}
          noEventsText="Nothing planned this week"
          listDayFormat={{ weekday: "long", day: "numeric", month: "long" }}
          listDaySideFormat={false}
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
    </div>
  );
}

function renderDayHeader(arg: DayHeaderContentArg) {
  const weekday = arg.date.toLocaleDateString("en-GB", { weekday: "short" });
  if (arg.view.type === "listWeek") {
    const today = ymd(arg.date) === todayYmd();
    return (
      <span className="font-display text-[13.5px] font-semibold">
        {arg.date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
        {today && <span className="ml-2 text-[12px] font-medium text-accent">Today</span>}
      </span>
    );
  }
  if (arg.view.type === "dayGridMonth") {
    return <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">{weekday}</span>;
  }
  const today = ymd(arg.date) === todayYmd();
  return (
    <span className="flex flex-col items-center gap-1">
      <span className={`text-[11px] font-medium uppercase tracking-[0.06em] ${today ? "text-accent" : "text-muted"}`}>{weekday}</span>
      <span
        className={`font-display flex h-8 w-8 items-center justify-center rounded-full text-[17px] font-semibold tabular-nums ${
          today ? "bg-accent text-accent-ink" : "text-ink"
        }`}
      >
        {arg.date.getDate()}
      </span>
    </span>
  );
}

function renderEvent(arg: EventContentArg) {
  const fixed = arg.event.extendedProps.kind === "fixed";
  if (arg.view.type === "listWeek") {
    return (
      <span className="text-[13.5px] text-ink">
        {arg.event.title}
        {fixed && <Icon name="lock" size={11} className="ml-1.5 inline -translate-y-px text-muted" />}
      </span>
    );
  }
  return (
    <div className="fc-ev">
      <div className="fc-ev-title">
        {fixed && <Icon name="lock" size={10} className="mr-1 inline -translate-y-px opacity-80" />}
        {arg.event.extendedProps.routine && <Icon name="repeat" size={10} className="mr-1 inline -translate-y-px opacity-60" />}
        {arg.event.title}
      </div>
      {arg.timeText && !arg.event.allDay && <div className="fc-ev-time">{arg.timeText}</div>}
    </div>
  );
}
