"use client";

import { useState } from "react";
import { addTask, deleteTask, moveLater, newTask, placed, setStatus, updateTask, useAppState } from "@/lib/store";
import { fmtDuration, toDate, todayYmd } from "@/lib/dates";
import type { Kind, Priority, Task } from "@/lib/types";
import { Field, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { ReminderChips } from "./Settings";
import { PRIORITY_COLORS, PRIORITY_NAMES, useNow, type Draft } from "./ui";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export function TaskEditor({ taskId, draft, onClose }: { taskId?: string; draft?: Draft; onClose: () => void }) {
  const state = useAppState();
  const existing = taskId ? state.tasks.find((t) => t.id === taskId) : undefined;
  const [form, setForm] = useState<Task>(() => existing ?? newTask(draft));
  const [tagText, setTagText] = useState(() => form.tags.join(", "));
  const now = useNow();
  const set = (patch: Partial<Task>) => setForm((f) => ({ ...f, ...patch }));

  if (taskId && !existing) return null;

  const save = () => {
    const title = form.title.trim();
    if (!title) return;
    const tags = tagText
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, "").toLowerCase())
      .filter(Boolean);
    const day = form.time && !form.day ? todayYmd() : form.day;
    const final = { ...form, title, tags, day, time: day ? form.time : null };
    if (existing) updateTask(existing.id, final);
    else addTask(final);
    const changedSlot =
      !existing ||
      existing.day !== final.day ||
      existing.time !== final.time ||
      existing.duration !== final.duration ||
      existing.kind !== final.kind;
    if (final.status === "todo" && final.day && final.time && changedSlot) placed(final.id);
    onClose();
  };

  const timedFlexible = !!existing && existing.status === "todo" && existing.kind === "flexible" && !!existing.day && !!existing.time;
  const missed = timedFlexible && toDate(existing.day!, existing.time).getTime() + existing.duration * 60000 < now;

  const durations = DURATIONS.includes(form.duration) ? DURATIONS : [...DURATIONS, form.duration].sort((a, b) => a - b);

  const footer = existing ? (
    <>
      <button
        className={`${ghostButton} text-danger`}
        onClick={() => {
          if (confirm(`Delete "${existing.title}"?`)) {
            deleteTask(existing.id);
            onClose();
          }
        }}
        aria-label="Delete task"
      >
        <Icon name="trash" />
      </button>
      {existing.status === "todo" ? (
        <button className={ghostButton} onClick={() => { setStatus(existing.id, "wont"); onClose(); }}>
          Won&apos;t Do
        </button>
      ) : (
        <button className={ghostButton} onClick={() => { setStatus(existing.id, "todo"); onClose(); }}>
          Reopen
        </button>
      )}
      <div className="flex-1" />
      {existing.status === "todo" && (
        <button className={ghostButton} onClick={() => { updateTask(existing.id, { ...form, title: form.title.trim() || existing.title }); setStatus(existing.id, "done"); onClose(); }}>
          <span className="flex items-center gap-1.5"><Icon name="check" size={16} /> Done</span>
        </button>
      )}
      <button className={primaryButton} onClick={save}>Save</button>
    </>
  ) : (
    <>
      <div className="flex-1" />
      <button className={ghostButton} onClick={onClose}>Cancel</button>
      <button className={primaryButton} onClick={save} disabled={!form.title.trim()}>Add task</button>
    </>
  );

  return (
    <Sheet title={existing ? "Edit task" : "New task"} onClose={onClose} footer={footer}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        {existing?.issue && existing.status === "todo" && (
          <div className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
            <div className="font-medium text-danger">Doesn&apos;t fit</div>
            <div className="text-muted">{existing.issue}. Pick a new time, shorten it, or change the deadline.</div>
          </div>
        )}
        {timedFlexible && (
          <button
            type="button"
            onClick={() => { moveLater(existing!.id); onClose(); }}
            className={`mb-4 flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${
              missed ? "border-danger/40 bg-danger/10 text-danger" : "border-line text-ink hover:bg-surface-2"
            }`}
          >
            <Icon name="clock" size={16} />
            {missed ? "Didn't do it, move it" : "Find another time"}
          </button>
        )}
        <input
          className={`${inputClass} mb-4 text-lg font-medium`}
          placeholder="What needs doing?"
          value={form.title}
          autoFocus={!existing}
          onChange={(e) => set({ title: e.target.value })}
        />

        <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1 text-sm">
          {(["flexible", "fixed"] as Kind[]).map((k) => (
            <button
              type="button"
              key={k}
              onClick={() => set({ kind: k })}
              className={`rounded-md py-1.5 font-medium ${form.kind === k ? "bg-surface shadow-sm" : "text-muted"}`}
            >
              {k === "fixed" ? "Fixed (never moved)" : "Flexible (can move)"}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <input type="date" className={inputClass} value={form.day ?? ""} onChange={(e) => set({ day: e.target.value || null })} />
          </Field>
          <Field label="Time">
            <div className="flex gap-1">
              <input type="time" step={900} className={inputClass} value={form.time ?? ""} onChange={(e) => set({ time: e.target.value || null })} />
              {form.time && (
                <button type="button" className="px-1 text-muted" onClick={() => set({ time: null })} aria-label="Clear time">
                  <Icon name="x" size={16} />
                </button>
              )}
            </div>
          </Field>
          <Field label="How long">
            <select className={inputClass} value={form.duration} onChange={(e) => set({ duration: Number(e.target.value) })}>
              {durations.map((d) => (
                <option key={d} value={d}>{fmtDuration(d)}</option>
              ))}
            </select>
          </Field>
          <Field label="Deadline">
            <input type="date" className={inputClass} value={form.deadline ?? ""} onChange={(e) => set({ deadline: e.target.value || null })} />
          </Field>
        </div>

        {form.time && (
          <Field label="Reminders">
            <ReminderChips value={form.reminders ?? state.settings.reminders} onChange={(reminders) => set({ reminders })} />
            {form.reminders && (
              <button type="button" className="mt-1.5 text-xs text-muted underline" onClick={() => set({ reminders: null })}>
                Use my usual reminders
              </button>
            )}
          </Field>
        )}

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

        <Field label="Priority">
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-surface-2 p-1 text-sm">
            {PRIORITY_NAMES.map((name, p) => (
              <button
                type="button"
                key={name}
                onClick={() => set({ priority: p as Priority })}
                className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-medium ${form.priority === p ? "bg-surface shadow-sm" : "text-muted"}`}
              >
                {p > 0 && <Icon name="flag" size={14} className="shrink-0" />}
                <span style={form.priority === p && p > 0 ? { color: PRIORITY_COLORS[p] } : undefined}>{name}</span>
              </button>
            ))}
          </div>
        </Field>

        <Field label="Tags">
          <input className={inputClass} placeholder="calls, outreach" value={tagText} onChange={(e) => setTagText(e.target.value)} />
        </Field>

        <Field label="Notes">
          <textarea className={`${inputClass} min-h-24`} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
