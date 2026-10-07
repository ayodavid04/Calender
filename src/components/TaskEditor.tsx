"use client";

import { useState } from "react";
import { addTask, deleteTask, moveLater, newTask, placed, setStatus, updateTask, useAppState } from "@/lib/store";
import { fmtDuration, toDate, todayYmd } from "@/lib/dates";
import type { Kind, Priority, Task } from "@/lib/types";
import { Field, Segmented, Sheet, ghostButton, inputClass, outlineButton, primaryButton } from "./Sheet";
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
        className={`${ghostButton} px-2.5 hover:text-danger`}
        onClick={() => {
          if (confirm(`Delete "${existing.title}"?`)) {
            deleteTask(existing.id);
            onClose();
          }
        }}
        aria-label="Delete task"
        title="Delete"
      >
        <Icon name="trash" size={16} />
      </button>
      {existing.status === "todo" ? (
        <button className={ghostButton} onClick={() => { setStatus(existing.id, "wont"); onClose(); }}>
          Won&apos;t do
        </button>
      ) : (
        <button className={ghostButton} onClick={() => { setStatus(existing.id, "todo"); onClose(); }}>
          Reopen
        </button>
      )}
      <div className="flex-1" />
      {existing.status === "todo" && (
        <button
          className={outlineButton}
          onClick={() => { updateTask(existing.id, { ...form, title: form.title.trim() || existing.title }); setStatus(existing.id, "done"); onClose(); }}
        >
          <Icon name="check" size={15} /> Done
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
    <Sheet title={existing ? "Task" : "New task"} onClose={onClose} footer={footer}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        {existing?.issue && existing.status === "todo" && (
          <div className="mb-4 rounded-[var(--radius-md)] bg-danger/10 px-3 py-2.5 text-[13px]">
            <div className="font-medium text-danger">Doesn&apos;t fit</div>
            <div className="text-ink-2">{existing.issue}. Pick a new time, shorten it, or change the deadline.</div>
          </div>
        )}

        <input
          className="font-display mb-1 w-full bg-transparent text-[20px] font-semibold text-ink outline-none placeholder:text-muted"
          placeholder="What needs doing?"
          value={form.title}
          autoFocus={!existing}
          onChange={(e) => set({ title: e.target.value })}
        />
        <textarea
          className="mb-5 min-h-[40px] w-full resize-none bg-transparent text-[14px] text-ink-2 outline-none placeholder:text-muted"
          placeholder="Notes"
          rows={form.notes ? 3 : 1}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />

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

        <Field label="Can the app move it?">
          <Segmented
            className="w-full"
            value={form.kind}
            onChange={(kind: Kind) => set({ kind })}
            options={[
              { value: "flexible", label: "Flexible, can move" },
              { value: "fixed", label: <><Icon name="lock" size={12} /> Fixed</> },
            ]}
          />
        </Field>

        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Date">
            <input type="date" className={inputClass} value={form.day ?? ""} onChange={(e) => set({ day: e.target.value || null })} />
          </Field>
          <Field label="Time">
            <div className="relative">
              <input type="time" step={900} className={inputClass} value={form.time ?? ""} onChange={(e) => set({ time: e.target.value || null })} />
              {form.time && (
                <button type="button" className="absolute right-8 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-ink" onClick={() => set({ time: null })} aria-label="Clear time">
                  <Icon name="x" size={14} />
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
          <Field label="Remind me">
            <ReminderChips value={form.reminders ?? state.settings.reminders} onChange={(reminders) => set({ reminders })} />
            {form.reminders && (
              <button type="button" className="mt-2 text-[12px] text-muted underline decoration-line-strong underline-offset-2 hover:text-ink" onClick={() => set({ reminders: null })}>
                Use my usual reminders
              </button>
            )}
          </Field>
        )}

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
          <Field label="Tags">
            <input className={inputClass} placeholder="calls, outreach" value={tagText} onChange={(e) => setTagText(e.target.value)} />
          </Field>
        </div>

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
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
