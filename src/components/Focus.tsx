"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { updateTask, useAppState } from "@/lib/store";
import { fmtDuration, todayYmd, ymd } from "@/lib/dates";
import { advance, focusStats, minutesSoFar, timeLeft, withSession, type FocusTimer } from "@/lib/focus";
import { getState } from "@/lib/store";
import type { Task } from "@/lib/types";
import { Icon } from "./Icon";
import { ghostButton, outlineButton, primaryButton, smallSelect } from "./Sheet";

/* ---------- The timer, kept in this browser so it survives closing the app ---------- */

const KEY = "planner:focus";
const listeners = new Set<() => void>();
let cached: FocusTimer | null | undefined;

function readTimer(): FocusTimer | null {
  if (cached !== undefined) return cached;
  try {
    const raw = localStorage.getItem(KEY);
    cached = raw ? (JSON.parse(raw) as FocusTimer) : null;
  } catch {
    cached = null;
  }
  return cached;
}

function writeTimer(t: FocusTimer | null) {
  cached = t;
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify(t));
    else localStorage.removeItem(KEY);
  } catch {
    // keep it in memory
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useFocusTimer(): FocusTimer | null {
  return useSyncExternalStore(subscribe, readTimer, () => null);
}

function logFocus(taskId: string | null, minutes: number, at: number) {
  if (!taskId || minutes <= 0) return;
  const t = getState().tasks.find((x) => x.id === taskId);
  if (t) updateTask(taskId, { focus: withSession(t, ymd(new Date(at)), minutes) });
}

let audio: AudioContext | null = null;
function chime() {
  try {
    if (!audio) return;
    const now = audio.currentTime;
    for (const [i, f] of [660, 880].entries()) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.2, now + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.5);
      o.connect(g).connect(audio.destination);
      o.start(now + i * 0.18);
      o.stop(now + i * 0.18 + 0.55);
    }
  } catch {
    // no sound, no problem
  }
}

export function startFocus(task: Pick<Task, "id" | "title"> | null) {
  const { focusMinutes, breakMinutes } = getState().settings;
  try {
    // iPhone only allows sound after a tap, so open the audio on the tap that starts the timer.
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;
  }
  const now = Date.now();
  writeTimer({
    taskId: task?.id ?? null,
    title: task?.title ?? "Focus",
    phase: "focus",
    endsAt: now + focusMinutes * 60000,
    leftMs: null,
    phaseStartedAt: now,
    focusMin: focusMinutes,
    breakMin: breakMinutes,
  });
}

const pause = (t: FocusTimer) => writeTimer({ ...t, leftMs: timeLeft(t, Date.now()), endsAt: null });
const resume = (t: FocusTimer) => writeTimer({ ...t, endsAt: Date.now() + (t.leftMs ?? 0), leftMs: null });
function stop(t: FocusTimer) {
  logFocus(t.taskId, minutesSoFar(t, Date.now()), Date.now());
  writeTimer(null);
}

/** Ticks once a second while a timer exists, moving it on (and logging) when a phase ends. */
export function useFocusTick(): number {
  const timer = useFocusTimer();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timer) return;
    const step = () => {
      const t = readTimer();
      const at = Date.now();
      setNow(at);
      if (!t) return;
      const a = advance(t, at);
      if (a.timer === t) return;
      logFocus(t.taskId, a.logMinutes, t.endsAt ?? at);
      writeTimer(a.timer);
      if (a.ended && document.visibilityState === "visible") chime();
    };
    step();
    const id = setInterval(step, 1000);
    document.addEventListener("visibilitychange", step);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", step);
    };
  }, [timer]);
  return now;
}

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/* ---------- Floating bar while a session runs ---------- */

export function FocusBar({ onOpen }: { onOpen: () => void }) {
  const timer = useFocusTimer();
  const now = useFocusTick();
  if (!timer) return null;
  const running = timer.endsAt !== null;
  return (
    <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 z-30 flex items-center gap-1 rounded-full border border-line bg-surface py-1 pl-3 pr-1 shadow-[var(--shadow-float)] md:bottom-5 md:left-[calc(56px+256px+1.25rem)]">
      <button onClick={onOpen} className="flex items-center gap-2 text-left">
        <span className={`h-2 w-2 rounded-full ${timer.phase === "focus" ? "bg-danger" : "bg-[#3f9b6e]"}`} />
        <span className="font-display text-[15px] font-semibold tabular-nums">{clock(timeLeft(timer, now))}</span>
        <span className="max-w-[120px] truncate text-[12.5px] text-muted md:max-w-[200px]">{timer.phase === "focus" ? timer.title : "Break"}</span>
      </button>
      <button
        onClick={() => (running ? pause(timer) : resume(timer))}
        className="ml-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-ink-2 hover:bg-hover"
      >
        {running ? "Pause" : "Resume"}
      </button>
    </div>
  );
}

/* ---------- The Focus screen ---------- */

export function FocusView({ onMenu }: { onMenu: () => void }) {
  const state = useAppState();
  const timer = useFocusTimer();
  const now = useFocusTick();
  const today = todayYmd(new Date(now));
  const stats = useMemo(() => focusStats(state, today), [state, today]);
  const choices = useMemo(
    () =>
      state.tasks
        .filter((t) => t.status === "todo" && (t.day === today || (!t.day && !t.routineId)) && t.priority > 0)
        .sort((a, b) => (a.time ?? "99") < (b.time ?? "99") ? -1 : 1),
    [state.tasks, today],
  );
  const [pick, setPick] = useState<string>("");
  const picked = choices.find((t) => t.id === pick) ?? null;
  const total = timer ? (timer.phase === "focus" ? timer.focusMin : timer.breakMin) * 60000 : state.settings.focusMinutes * 60000;
  const left = timer ? timeLeft(timer, now) : total;
  const progress = 1 - left / total;

  return (
    <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8">
      <header className="mx-auto flex w-full max-w-[640px] items-center gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-10 md:pt-7">
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[26px]">Focus</h1>
        <button onClick={onMenu} className="order-last -mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Lists">
          <Icon name="menu" />
        </button>
      </header>

      <div className="mx-auto w-full max-w-[640px] px-4 md:px-10">
        <div className="flex flex-col items-center rounded-[var(--radius-lg)] border border-line bg-surface px-5 py-8">
          <div className="relative flex h-[200px] w-[200px] items-center justify-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
              <circle cx="50" cy="50" r="46" fill="none" stroke="var(--line)" strokeWidth="3" />
              <circle
                cx="50"
                cy="50"
                r="46"
                fill="none"
                stroke={timer?.phase === "break" ? "#3f9b6e" : "var(--accent)"}
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 46}
                strokeDashoffset={2 * Math.PI * 46 * (1 - Math.min(1, Math.max(0, progress)))}
                style={{ transition: "stroke-dashoffset 1s linear" }}
              />
            </svg>
            <div className="flex flex-col items-center">
              <span className="font-display text-[44px] font-semibold tabular-nums leading-none">{clock(left)}</span>
              <span className="mt-2 text-[12.5px] font-medium uppercase tracking-[0.08em] text-muted">
                {timer ? (timer.phase === "focus" ? (timer.endsAt ? "Focus" : "Paused") : "Break") : "Ready"}
              </span>
            </div>
          </div>

          <p className="mt-5 max-w-full truncate text-[15px] font-medium text-ink">{timer ? timer.title : picked?.title ?? "Pick a task, or just focus"}</p>

          {!timer && (
            <select className={`${smallSelect} mt-3 max-w-full`} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Task to focus on">
              <option value="">No task</option>
              {choices.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {!timer && (
              <button className={primaryButton} onClick={() => startFocus(picked)}>
                Start {state.settings.focusMinutes} min
              </button>
            )}
            {timer && (
              <>
                <button className={outlineButton} onClick={() => (timer.endsAt ? pause(timer) : resume(timer))}>
                  {timer.endsAt ? "Pause" : "Resume"}
                </button>
                {timer.phase === "break" ? (
                  <button className={primaryButton} onClick={() => { writeTimer(null); startFocus(timer.taskId ? { id: timer.taskId, title: timer.title } : null); }}>
                    Skip break
                  </button>
                ) : null}
                <button className={ghostButton} onClick={() => stop(timer)}>
                  Stop
                </button>
              </>
            )}
          </div>
          <p className="mt-4 text-center text-[12px] text-muted">
            {state.settings.focusMinutes} min focus, {state.settings.breakMinutes} min break. Change it in Settings. A chime plays at the end if the app is open.
          </p>
        </div>

        <h2 className="font-display mb-3 mt-8 text-[15px] font-semibold">Focus time</h2>
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Today" minutes={stats.today} />
          <Stat label="Last 7 days" minutes={stats.week} />
        </div>
        {stats.byList.length > 0 && (
          <div className="mt-5 space-y-2">
            {stats.byList.map((l) => (
              <div key={l.name} className="flex items-center gap-3 text-[13.5px]">
                <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                <span className="w-24 truncate text-ink-2">{l.name}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
                  <span className="block h-full rounded-full" style={{ width: `${(l.minutes / stats.week) * 100}%`, background: l.color }} />
                </span>
                <span className="w-14 text-right tabular-nums text-muted">{fmtDuration(l.minutes)}</span>
              </div>
            ))}
          </div>
        )}
        {stats.byTask.length > 0 && (
          <ul className="mt-5 divide-y divide-line rounded-[var(--radius-md)] border border-line">
            {stats.byTask.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2.5 text-[13.5px]">
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <span className="tabular-nums text-muted">{fmtDuration(t.minutes)}</span>
              </li>
            ))}
          </ul>
        )}
        {stats.week === 0 && <p className="mt-3 text-[13px] text-muted">Nothing logged yet. Finished and stopped sessions show here.</p>}
      </div>
    </div>
  );
}

function Stat({ label, minutes }: { label: string; minutes: number }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-line bg-surface px-4 py-3">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="font-display mt-1 text-[22px] font-semibold tabular-nums">{minutes ? fmtDuration(minutes) : "0m"}</div>
    </div>
  );
}
