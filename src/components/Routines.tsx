"use client";

import { useMemo, useState } from "react";
import { deleteRoutine, saveRoutine, useAppState } from "@/lib/store";
import { describeRoutine, streak } from "@/lib/routines";
import { fmtDay, fmtDuration, fmtTime, todayYmd } from "@/lib/dates";
import type { Priority, RoutineFreq } from "@/lib/types";
import { Icon } from "./Icon";
import { Field, Segmented, Sheet, ghostButton, inputClass, primaryButton, smallSelect } from "./Sheet";
import { INBOX_COLOR, PRIORITY_COLORS, PRIORITY_NAMES, useNow, useUI } from "./ui";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

/** The Routines screen: what your week is built on, with streaks. */
export function RoutinesView({ onMenu }: { onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const routines = state.routines ?? [];

  const next = useMemo(() => {
    const m = new Map<string, { day: string; time: string | null }>();
    for (const t of [...state.tasks].sort((a, b) => ((a.day ?? "") + (a.time ?? "") < (b.day ?? "") + (b.time ?? "") ? -1 : 1))) {
      if (t.routineId && t.status === "todo" && t.day && t.day >= today && !m.has(t.routineId)) m.set(t.routineId, { day: t.day, time: t.time });
    }
    return m;
  }, [state.tasks, today]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-[840px] items-center gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-10 md:pb-4 md:pt-7">
        <button onClick={onMenu} className="-ml-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Lists">
          <Icon name="menu" />
        </button>
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">
          Routines
          {routines.length > 0 && <span className="ml-2.5 text-[15px] font-normal text-muted tabular-nums">{routines.length}</span>}
        </h1>
        <button onClick={() => ui.openRoutine()} className={primaryButton}>
          <Icon name="plus" size={15} /> New routine
        </button>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-32 md:px-10 md:pb-10">
        <div className="mx-auto max-w-[760px]">
          <p className="mb-6 max-w-[560px] text-[13.5px] leading-relaxed text-muted">
            The things your week is built on. Each one goes on your calendar for the next two weeks, at its ideal time when
            that&apos;s free. When an appointment lands on one, it moves to another free time in its window.
          </p>

          {routines.length === 0 && (
            <div className="rounded-[var(--radius-lg)] border border-dashed border-line-strong px-6 py-10 text-center">
              <p className="font-display text-[15px] font-medium text-ink-2">No routines yet</p>
              <p className="mx-auto mt-1 max-w-[360px] text-[13px] text-muted">
                Start with one you already do, like gym most evenings or trade prep on weekday mornings.
              </p>
            </div>
          )}

          <ul>
            {routines.map((r) => {
              const list = state.lists.find((l) => l.id === r.listId);
              const s = streak(r, state.tasks, new Date(now));
              const n = next.get(r.id);
              return (
                <li key={r.id} className="group relative">
                  <button
                    onClick={() => ui.openRoutine(r.id)}
                    className={`flex w-full items-center gap-3.5 rounded-[var(--radius-sm)] px-1.5 py-3 text-left transition-colors hover:bg-hover ${r.active ? "" : "opacity-55"}`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)]" style={{ background: `color-mix(in srgb, ${list?.color ?? INBOX_COLOR} 14%, transparent)`, color: list?.color ?? INBOX_COLOR }}>
                      <Icon name="repeat" size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-ink">
                        {r.title}
                        {!r.active && <span className="ml-2 text-[12px] font-normal text-muted">Paused</span>}
                      </span>
                      <span className="block truncate text-[12.5px] text-muted">{describeRoutine(r)}</span>
                    </span>
                    <span className="hidden shrink-0 text-right sm:block">
                      {n && r.active && (
                        <span className="block text-[12px] text-ink-2">
                          Next {fmtDay(n.day)}
                          {n.time ? `, ${fmtTime(n.time)}` : ""}
                        </span>
                      )}
                      <span className={`flex items-center justify-end gap-1 text-[12px] ${s ? "text-warn" : "text-muted"}`}>
                        <Icon name="flame" size={12} />
                        {s} {r.freq.type === "perWeek" ? (s === 1 ? "week" : "weeks") : "in a row"}
                      </span>
                    </span>
                  </button>
                  <div className="pointer-events-none absolute bottom-0 left-[52px] right-1.5 h-px bg-line group-last:hidden" />
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

type FreqKind = RoutineFreq["type"];

export function RoutineEditor({ routineId, onClose }: { routineId?: string; onClose: () => void }) {
  const state = useAppState();
  const existing = routineId ? (state.routines ?? []).find((r) => r.id === routineId) : undefined;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [listId, setListId] = useState<string | null>(existing?.listId ?? null);
  const [duration, setDuration] = useState(existing?.duration ?? 60);
  const [kind, setKind] = useState<FreqKind>(existing?.freq.type ?? "daily");
  const [days, setDays] = useState<number[]>(existing?.freq.type === "days" ? existing.freq.days : [1, 2, 3, 4, 5]);
  const [times, setTimes] = useState(existing?.freq.type === "perWeek" ? existing.freq.times : 3);
  const [start, setStart] = useState(existing?.window.start ?? "17:00");
  const [end, setEnd] = useState(existing?.window.end ?? "21:00");
  const [ideal, setIdeal] = useState<string>(existing?.ideal ?? "18:00");
  const [priority, setPriority] = useState<Priority>(existing?.priority ?? 2);
  const [active, setActive] = useState(existing?.active ?? true);

  const freq: RoutineFreq = kind === "daily" ? { type: "daily" } : kind === "days" ? { type: "days", days } : { type: "perWeek", times };
  const windowMins = (toMin(end) - toMin(start));
  const problem = !title.trim()
    ? "Give it a name"
    : windowMins < duration
      ? `The window is shorter than ${fmtDuration(duration)}`
      : kind === "days" && !days.length
        ? "Pick at least one day"
        : ideal && (toMin(ideal) < toMin(start) || toMin(ideal) + duration > toMin(end))
          ? "The ideal time has to fit inside the window"
          : null;

  const save = () => {
    if (problem) return;
    saveRoutine({ id: existing?.id, title: title.trim(), listId, duration, freq, window: { start, end }, ideal: ideal || null, priority, active });
    onClose();
  };

  return (
    <Sheet
      title={existing ? "Routine" : "New routine"}
      onClose={onClose}
      footer={
        <>
          {existing && (
            <button
              className={`${ghostButton} px-2.5 hover:text-danger`}
              onClick={() => {
                if (confirm(`Delete the routine "${existing.title}"? Its upcoming slots come off the calendar. Past ones stay.`)) {
                  deleteRoutine(existing.id);
                  onClose();
                }
              }}
              aria-label="Delete routine"
              title="Delete"
            >
              <Icon name="trash" size={16} />
            </button>
          )}
          {existing && (
            <button className={ghostButton} onClick={() => setActive(!active)}>
              {active ? "Pause" : "Resume"}
            </button>
          )}
          <div className="flex-1" />
          {problem && title && <span className="mr-1 hidden text-[12px] text-danger sm:inline">{problem}</span>}
          <button className={ghostButton} onClick={onClose}>Cancel</button>
          <button className={primaryButton} onClick={save} disabled={!!problem}>
            {existing ? "Save" : "Add routine"}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input
          className="font-display mb-5 w-full bg-transparent text-[20px] font-semibold text-ink outline-none placeholder:text-muted"
          placeholder="e.g. Gym, Trade prep, Read"
          value={title}
          autoFocus={!existing}
          onChange={(e) => setTitle(e.target.value)}
        />

        {!active && <p className="mb-4 rounded-[var(--radius-md)] bg-sunken px-3 py-2 text-[13px] text-ink-2">Paused. It won&apos;t go on the calendar until you resume it.</p>}

        <Field label="How often">
          <Segmented
            className="w-full"
            value={kind}
            onChange={setKind}
            options={[
              { value: "daily", label: "Every day" },
              { value: "days", label: "Certain days" },
              { value: "perWeek", label: "Times a week" },
            ]}
          />
          {kind === "days" && (
            <div className="mt-2.5 flex gap-1">
              {WEEK.map((d) => {
                const on = days.includes(d);
                return (
                  <button
                    type="button"
                    key={d}
                    aria-pressed={on}
                    onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
                    className={`h-9 flex-1 rounded-[var(--radius-sm)] text-[13px] font-medium transition-colors ${on ? "bg-accent text-accent-ink" : "bg-sunken text-muted hover:text-ink"}`}
                  >
                    {LETTERS[d]}
                  </button>
                );
              })}
            </div>
          )}
          {kind === "perWeek" && (
            <div className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink-2">
              <select className={smallSelect} value={times} onChange={(e) => setTimes(Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              times a week. The app picks the days, spread out.
            </div>
          )}
        </Field>

        <Field label="Between" hint="It only ever goes inside this window, even when it has to move.">
          <div className="flex items-center gap-2">
            <input type="time" step={900} className={inputClass} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
            <span className="text-[13px] text-muted">and</span>
            <input type="time" step={900} className={inputClass} value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} />
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Ideally at">
            <input type="time" step={900} className={inputClass} value={ideal} onChange={(e) => setIdeal(e.target.value)} />
          </Field>
          <Field label="How long">
            <select className={inputClass} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {DURATIONS.map((d) => <option key={d} value={d}>{fmtDuration(d)}</option>)}
            </select>
          </Field>
        </div>

        <Field label="List">
          <select className={inputClass} value={listId ?? ""} onChange={(e) => setListId(e.target.value || null)}>
            <option value="">Inbox</option>
            {state.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>

        <Field label="Priority" hint="Decides what gives way when things clash.">
          <Segmented
            className="w-full"
            value={priority}
            onChange={setPriority}
            options={PRIORITY_NAMES.map((name, p) => ({
              value: p as Priority,
              label: <span style={priority === p && p > 0 ? { color: PRIORITY_COLORS[p] } : undefined}>{name}</span>,
            }))}
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function toMin(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
