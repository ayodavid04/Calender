"use client";

import { useState } from "react";
import { addTask, deleteTask, findTime, moveLater, newTask, placed, setStatus, toggleDone, updateTask, useAppState, uid } from "@/lib/store";
import { addMinutes, fmtDuration, fmtTime, toDate, todayYmd } from "@/lib/dates";
import type { ChecklistItem, Priority, Task } from "@/lib/types";
import { Field, Segmented, Sheet, ghostButton, inputClass, outlineButton, primaryButton } from "./Sheet";
import { startFocus } from "./Focus";
import { Icon } from "./Icon";
import { ReminderChips } from "./Settings";
import { PRIORITY_COLORS, PRIORITY_NAMES, useNow, useUI, type Draft } from "./ui";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

/** How a task gets its time: the app picks, you pick, or it's just a to-do. */
type When = "auto" | "pick" | "none";

/**
 * One editor for the three kinds of thing on the calendar:
 *  task          a to-do, flexible, can have a time (yours or one the app finds)
 *  event         an appointment, fixed, never moved
 *  routine slot  a copy a routine put on the calendar
 */
export function TaskEditor({ taskId, draft, onClose }: { taskId?: string; draft?: Draft; onClose: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const existing = taskId ? state.tasks.find((t) => t.id === taskId) : undefined;
  const [form, setForm] = useState<Task>(() => existing ?? newTask(draft));
  const [tagText, setTagText] = useState(() => form.tags.join(", "));
  const [when, setWhen] = useState<When>(() => (form.time ? "pick" : existing ? "none" : "auto"));
  const now = useNow();
  const set = (patch: Partial<Task>) => setForm((f) => ({ ...f, ...patch }));

  if (taskId && !existing) return null;

  const isEvent = form.kind === "fixed";
  const routine = form.routineId ? (state.routines ?? []).find((r) => r.id === form.routineId) : undefined;
  const isNew = !existing;
  const mode: When = isEvent || routine ? "pick" : when;

  const save = () => {
    const title = form.title.trim();
    if (!title) return;
    if (isEvent && (!form.day || !form.time)) return;
    const tags = tagText
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, "").toLowerCase())
      .filter(Boolean);
    const time = mode === "pick" ? form.time : null;
    const day = mode === "auto" ? null : time && !form.day ? todayYmd() : form.day;
    const final: Task = { ...form, title, tags, day, time: day ? time : null };
    // A new time means its constant reminders should start again.
    if (existing && (existing.day !== final.day || existing.time !== final.time)) final.ackAt = null;
    if (existing) updateTask(existing.id, final);
    else addTask(final);

    if (final.status === "todo") {
      if (mode === "auto") findTime(final.id);
      else if (final.day && final.time) {
        const changedSlot =
          !existing ||
          existing.day !== final.day ||
          existing.time !== final.time ||
          existing.duration !== final.duration ||
          existing.kind !== final.kind;
        if (changedSlot) placed(final.id);
      }
    }
    onClose();
  };

  const timedFlexible = !!existing && existing.status === "todo" && existing.kind === "flexible" && !!existing.day && !!existing.time;
  const missed = timedFlexible && toDate(existing.day!, existing.time).getTime() + existing.duration * 60000 < now;
  const durations = DURATIONS.includes(form.duration) ? DURATIONS : [...DURATIONS, form.duration].sort((a, b) => a - b);
  const canSave = !!form.title.trim() && (!isEvent || (!!form.day && !!form.time));

  const footer = existing ? (
    <>
      {routine ? (
        <button className={ghostButton} onClick={() => { setStatus(existing.id, "wont"); onClose(); }} title="Skip just this one">
          Skip this time
        </button>
      ) : (
        <>
          <button
            className={`${ghostButton} px-2.5 hover:text-danger`}
            onClick={() => {
              if (confirm(`Delete "${existing.title}"?`)) {
                deleteTask(existing.id);
                onClose();
              }
            }}
            aria-label="Delete"
            title="Delete"
          >
            <Icon name="trash" size={16} />
          </button>
          {existing.status === "todo" && !isEvent && (
            <button className={ghostButton} onClick={() => { setStatus(existing.id, "wont"); onClose(); }}>
              Won&apos;t do
            </button>
          )}
        </>
      )}
      {existing.status !== "todo" && (
        <button className={ghostButton} onClick={() => { setStatus(existing.id, "todo"); onClose(); }}>
          Reopen
        </button>
      )}
      <div className="flex-1" />
      {existing.status === "todo" && !isEvent && (
        <button
          className={outlineButton}
          onClick={() => { updateTask(existing.id, { ...form, title: form.title.trim() || existing.title }); setStatus(existing.id, "done"); onClose(); }}
        >
          <Icon name="check" size={15} /> Done
        </button>
      )}
      <button className={primaryButton} onClick={save} disabled={!canSave}>Save</button>
    </>
  ) : (
    <>
      <div className="flex-1" />
      <button className={ghostButton} onClick={onClose}>Cancel</button>
      <button className={primaryButton} onClick={save} disabled={!canSave}>
        {isEvent ? "Add event" : mode === "auto" ? "Add and find a time" : "Add task"}
      </button>
    </>
  );

  const sheetTitle = routine ? "Routine slot" : isEvent ? (isNew ? "New event" : "Event") : isNew ? "New task" : "Task";

  return (
    <Sheet title={sheetTitle} onClose={onClose} footer={footer}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        {isNew && (
          <Segmented
            className="mb-5 w-full"
            value={isEvent ? "event" : "task"}
            onChange={(v) => {
              if (v === "routine") {
                ui.openRoutine();
                return;
              }
              if (v === "event") set({ kind: "fixed", day: form.day ?? todayYmd(), time: form.time ?? "09:00", duration: Math.max(form.duration, 60) });
              else set({ kind: "flexible" });
            }}
            options={[
              { value: "task", label: "Task" },
              { value: "event", label: "Event" },
              { value: "routine", label: "Routine" },
            ]}
          />
        )}

        {routine && (
          <div className="mb-4 flex items-center gap-2 rounded-[var(--radius-md)] bg-sunken px-3 py-2.5 text-[13px] text-ink-2">
            <Icon name="repeat" size={14} className="shrink-0 text-muted" />
            <span className="flex-1">
              Part of your <b className="font-medium text-ink">{routine.title}</b> routine. Changes here only affect this one.
            </span>
            <button type="button" onClick={() => ui.openRoutine(routine.id)} className="shrink-0 font-medium text-accent hover:underline">
              Edit routine
            </button>
          </div>
        )}

        {existing?.issue && existing.status === "todo" && (
          <div className="mb-4 rounded-[var(--radius-md)] bg-danger/10 px-3 py-2.5 text-[13px]">
            <div className="font-medium text-danger">Doesn&apos;t fit</div>
            <div className="text-ink-2">{existing.issue}. Pick a new time, shorten it, or change the deadline.</div>
          </div>
        )}

        <input
          className="font-display mb-1 w-full bg-transparent text-[20px] font-semibold text-ink outline-none placeholder:text-muted"
          placeholder={isEvent ? "e.g. Doctor, Meeting with Gaz" : "What needs doing?"}
          value={form.title}
          autoFocus={isNew}
          onChange={(e) => set({ title: e.target.value })}
        />
        <textarea
          className="mb-5 min-h-[40px] w-full resize-none bg-transparent text-[14px] text-ink-2 outline-none placeholder:text-muted"
          placeholder={isEvent ? "Where, who, notes" : "Notes"}
          rows={form.notes ? Math.min(14, Math.max(3, form.notes.split("\n").length)) : 1}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
        <NoteLinks text={form.notes} />

        {!isEvent && <Checklist items={form.checklist ?? []} onChange={(checklist) => set({ checklist })} />}

        {routine?.holdsTasks && routine.listId && <BlockTodos listId={routine.listId} />}

        {existing?.status === "todo" && !isEvent && (
          <button
            type="button"
            onClick={() => { startFocus(existing); onClose(); }}
            className="mb-2 flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-sunken px-3 py-2 text-[13px] font-medium text-ink-2 transition-colors hover:text-ink"
          >
            <Icon name="flame" size={15} />
            Focus on this ({state.settings.focusMinutes} min)
          </button>
        )}

        {timedFlexible && (
          <button
            type="button"
            onClick={() => { moveLater(existing!.id); onClose(); }}
            className={`mb-5 flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-[13px] font-medium transition-colors ${
              missed ? "bg-danger/10 text-danger hover:bg-danger/15" : "bg-sunken text-ink-2 hover:text-ink"
            }`}
          >
            <Icon name="clock" size={15} />
            {missed ? "Didn't do it, move it" : "Find another time"}
          </button>
        )}

        {isEvent ? (
          <EventTimes form={form} set={set} />
        ) : (
          <>
            {!routine && (
              <Field label="When">
                <Segmented
                  className="w-full"
                  value={when}
                  onChange={setWhen}
                  options={[
                    { value: "auto", label: "Find a time" },
                    { value: "pick", label: "I'll pick" },
                    { value: "none", label: "No time" },
                  ]}
                />
                {when === "auto" && (
                  <p className="mt-2 text-[12px] leading-relaxed text-muted">
                    The app puts it in the first free slot in its list&apos;s hours, before the deadline. Higher priority
                    can move less important things out of the way.
                  </p>
                )}
              </Field>
            )}

            <div className="grid grid-cols-2 gap-x-3">
              {mode === "pick" && (
                <>
                  <Field label="Date">
                    <input type="date" className={inputClass} value={form.day ?? ""} onChange={(e) => set({ day: e.target.value || null })} />
                  </Field>
                  <Field label="Time">
                    <input type="time" step={900} className={inputClass} value={form.time ?? ""} onChange={(e) => set({ time: e.target.value || null })} />
                  </Field>
                </>
              )}
              {mode === "none" && (
                <Field label="Day (optional)">
                  <input type="date" className={inputClass} value={form.day ?? ""} onChange={(e) => set({ day: e.target.value || null })} />
                </Field>
              )}
              {mode !== "none" && (
                <Field label="How long">
                  <select className={inputClass} value={form.duration} onChange={(e) => set({ duration: Number(e.target.value) })}>
                    {durations.map((d) => <option key={d} value={d}>{fmtDuration(d)}</option>)}
                  </select>
                </Field>
              )}
              {!routine && (
                <Field label="Deadline">
                  <input type="date" className={inputClass} value={form.deadline ?? ""} onChange={(e) => set({ deadline: e.target.value || null })} />
                </Field>
              )}
            </div>

            {!routine && (
              <Field label="Priority">
                <Segmented
                  className="w-full"
                  value={form.priority}
                  onChange={(priority: Priority) => set({ priority })}
                  options={PRIORITY_NAMES.map((name, p) => ({
                    value: p as Priority,
                    label: (
                      <>
                        {p > 0 && <Icon name="flag" size={12} className="shrink-0" />}
                        <span style={form.priority === p && p > 0 ? { color: PRIORITY_COLORS[p] } : undefined}>{name}</span>
                      </>
                    ),
                  }))}
                />
              </Field>
            )}
          </>
        )}

        {mode !== "none" && (
          <Field label="Remind me">
            <ReminderChips
              value={form.reminders ?? (routine ? state.settings.routineReminders : isEvent ? state.settings.eventReminders : state.settings.reminders)}
              onChange={(reminders) => set({ reminders })}
            />
            {form.reminders && (
              <button type="button" className="mt-2 text-[12px] text-muted underline decoration-line-strong underline-offset-2 hover:text-ink" onClick={() => set({ reminders: null })}>
                Use my usual reminders
              </button>
            )}
            <label className="mt-3 flex items-center gap-2 text-[13px] text-ink-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--accent)]"
                checked={form.nag ?? ((isEvent && !routine) || form.priority === 3)}
                onChange={(e) => set({ nag: e.target.checked })}
              />
              Keep reminding me from the start until I tap it
            </label>
          </Field>
        )}

        {(form.day || isEvent) && !routine && (
          <label className="mb-5 flex items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={!!form.countdown} onChange={(e) => set({ countdown: e.target.checked })} />
            Count down to it (shows on Today, with alerts before)
          </label>
        )}

        {!routine && (
          <div className="grid grid-cols-2 gap-x-3">
            <Field label="List">
              <select className={inputClass} value={form.listId ?? ""} onChange={(e) => set({ listId: e.target.value || null })}>
                <option value="">Inbox</option>
                {state.folders.map((f) => {
                  const lists = state.lists.filter((l) => l.folderId === f.id);
                  return lists.length ? (
                    <optgroup key={f.id} label={f.name}>
                      {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </optgroup>
                  ) : null;
                })}
                {state.lists.filter((l) => !l.folderId).map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </Field>
            {!isEvent && (
              <Field label="Tags">
                <input className={inputClass} placeholder="calls, outreach" value={tagText} onChange={(e) => setTagText(e.target.value)} />
              </Field>
            )}
          </div>
        )}
        {!routine && <ProjectFields form={form} set={set} />}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/** Which client project it's for, and which part of it. Hidden until there's a project. */
function ProjectFields({ form, set }: { form: Task; set: (p: Partial<Task>) => void }) {
  const state = useAppState();
  const projects = (state.projects ?? []).filter((p) => p.status !== "done" || p.id === form.projectId);
  if (!projects.length) return null;
  const clients = new Map((state.clients ?? []).map((c) => [c.id, c]));
  const project = projects.find((p) => p.id === form.projectId);
  const name = (p: (typeof projects)[number]) => {
    const c = p.clientId ? clients.get(p.clientId) : undefined;
    return c ? `${c.business || c.name}: ${p.name}` : p.name;
  };
  return (
    <div className="grid grid-cols-2 gap-x-3">
      <Field label="Project">
        <select
          className={inputClass}
          value={form.projectId ?? ""}
          onChange={(e) => {
            const next = projects.find((p) => p.id === e.target.value);
            // A to-do with no list picks up the project's list, so Find a time uses its hours.
            set({ projectId: next?.id ?? null, featureId: null, doing: next ? form.doing : null, ...(next && !form.listId ? { listId: next.listId } : {}) });
          }}
        >
          <option value="">None</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{name(p)}</option>)}
        </select>
      </Field>
      {project && project.features.length > 0 && (
        <Field label="Part">
          <select className={inputClass} value={form.featureId ?? ""} onChange={(e) => set({ featureId: e.target.value || null })}>
            <option value="">None</option>
            {project.features.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
          </select>
        </Field>
      )}
    </div>
  );
}

/** Date, start and end for an appointment. */
function EventTimes({ form, set }: { form: Task; set: (p: Partial<Task>) => void }) {
  const end = form.time ? addMinutes(form.time, form.duration) : "";
  const setEnd = (value: string) => {
    if (!form.time || !value) return;
    const [h1, m1] = form.time.split(":").map(Number);
    const [h2, m2] = value.split(":").map(Number);
    const mins = h2 * 60 + m2 - (h1 * 60 + m1);
    if (mins > 0) set({ duration: mins });
  };
  return (
    <>
      <Field label="Date">
        <input type="date" className={inputClass} value={form.day ?? ""} onChange={(e) => set({ day: e.target.value || null })} />
      </Field>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Starts">
          <input type="time" step={300} className={inputClass} value={form.time ?? ""} onChange={(e) => set({ time: e.target.value || null })} />
        </Field>
        <Field label="Ends" hint={form.time ? `${fmtDuration(form.duration)}, until ${fmtTime(end)}` : undefined}>
          <input type="time" step={300} className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>
      <p className="-mt-2 mb-5 flex items-center gap-1.5 text-[12px] text-muted">
        <Icon name="lock" size={11} /> Events stay put. Flexible tasks and routines move around them.
      </p>
    </>
  );
}

/** Steps to tick off inside a task. */
/** Links in the notes as tappable buttons (a textarea can't open them). Label = text before the link, or the line above. */
function NoteLinks({ text }: { text: string }) {
  const lines = (text ?? "").split(/\r?\n/);
  const links: { label: string; url: string }[] = [];
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/https?:\/\/[^\s)]+/g)) {
      const url = m[0].replace(/[.,;:!?]+$/, "");
      const before = line.slice(0, m.index).replace(/[\s:|,-]+$/, "").trim();
      const after = line.slice((m.index ?? 0) + m[0].length).replace(/^[\s.,;:-]+/, "").trim();
      const label = [before, after].filter(Boolean).join(", ") || (lines[i - 1] ?? "").trim() || url;
      links.push({ label, url });
    }
  });
  if (!links.length) return null;
  return (
    <div className="-mt-3 mb-5 flex flex-col gap-1.5">
      {links.map((l, i) => (
        <a
          key={i}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 rounded-[var(--radius-md)] bg-sunken px-3 py-2 text-[13px] font-medium text-accent"
        >
          <Icon name="link" size={13} />
          <span className="truncate">{l.label}</span>
        </a>
      ))}
    </div>
  );
}

function Checklist({ items, onChange }: { items: ChecklistItem[]; onChange: (items: ChecklistItem[]) => void }) {
  const [text, setText] = useState("");
  const add = () => {
    if (!text.trim()) return;
    onChange([...items, { id: uid(), text: text.trim(), done: false }]);
    setText("");
  };
  const done = items.filter((i) => i.done).length;
  return (
    <div className="mb-5">
      {items.length > 0 && (
        <div className="mb-1.5 flex items-center gap-2 text-[12px] font-medium text-muted">
          Steps <span className="tabular-nums">{done}/{items.length}</span>
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-sunken">
            <span className="block h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${(done / items.length) * 100}%` }} />
          </span>
        </div>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id} className="group flex items-center gap-2.5 py-1">
            <button
              type="button"
              onClick={() => onChange(items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)))}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors ${item.done ? "border-accent bg-accent text-accent-ink" : "border-line-strong"}`}
              aria-label={item.done ? "Not done" : "Done"}
            >
              {item.done && <Icon name="check" size={10} />}
            </button>
            <span className={`flex-1 text-[13.5px] ${item.done ? "text-muted line-through decoration-line-strong" : "text-ink"}`}>{item.text}</span>
            <button
              type="button"
              onClick={() => onChange(items.filter((i) => i.id !== item.id))}
              className="p-0.5 text-muted opacity-0 hover:text-ink group-hover:opacity-100"
              aria-label={`Remove ${item.text}`}
            >
              <Icon name="x" size={13} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2.5 py-1">
        <Icon name="plus" size={15} className="shrink-0 text-muted" />
        <input
          className="flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
          placeholder="Add a step"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
        />
      </div>
    </div>
  );
}

/** Inside a block like "Travinyx building": that list's open to-dos, to tick off during it. */
function BlockTodos({ listId }: { listId: string }) {
  const state = useAppState();
  const list = state.lists.find((l) => l.id === listId);
  const todos = state.tasks
    .filter((t) => t.listId === listId && !t.routineId && t.kind === "flexible" && t.status === "todo")
    .sort((a, b) => b.priority - a.priority || ((a.deadline ?? "9999") < (b.deadline ?? "9999") ? -1 : 1))
    .slice(0, 8);
  return (
    <div className="mb-5 rounded-[var(--radius-md)] bg-sunken px-3 py-2.5">
      <div className="mb-1 text-[12px] font-medium text-muted">Your {list?.name} to-dos for this block</div>
      {todos.length === 0 && <p className="py-1 text-[13px] text-muted">Nothing waiting. Add {list?.name} tasks and they show up here.</p>}
      <ul>
        {todos.map((t) => (
          <li key={t.id} className="flex items-center gap-2.5 py-1">
            <button
              type="button"
              onClick={() => toggleDone(t.id)}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-[1.5px]"
              style={{ borderColor: PRIORITY_COLORS[t.priority] }}
              aria-label={`Mark ${t.title} done`}
            />
            <span className="flex-1 truncate text-[13.5px] text-ink">{t.title}</span>
            {t.deadline && <span className="text-[12px] text-muted">Due {t.deadline.slice(5).split("-").reverse().join("/")}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
