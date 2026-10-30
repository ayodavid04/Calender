"use client";

import { useMemo, useState } from "react";
import { parseQuickAdd } from "@/lib/quickAdd";
import { addTask, newTask, placed, useAppState } from "@/lib/store";
import { fmtDay, fmtDuration, fmtTime, todayYmd } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { Icon } from "./Icon";
import { PRIORITY_COLORS, PRIORITY_NAMES, useUI, type Draft } from "./ui";

export function QuickAdd({
  defaults = {},
  autoFocus,
  onAdded,
  placeholder = "Add a task, e.g. Gym tomorrow 6pm",
}: {
  defaults?: Draft;
  autoFocus?: boolean;
  onAdded?: (t: Task) => void;
  placeholder?: string;
}) {
  const state = useAppState();
  const ui = useUI();
  const [text, setText] = useState("");
  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text, state.lists) : null), [text, state.lists]);

  const toDraft = (): Draft | null => {
    if (!parsed || !parsed.title) return null;
    // "by Friday" is a deadline, so don't also pin it to the view's default day.
    const day = parsed.day ?? (parsed.deadline ? null : defaults.day) ?? null;
    return {
      ...defaults,
      title: parsed.title,
      day: parsed.time && !day ? todayYmd() : day,
      time: parsed.time ?? (parsed.day ? null : defaults.time ?? null),
      duration: parsed.duration ?? defaults.duration ?? 30,
      deadline: parsed.deadline ?? defaults.deadline ?? null,
      tags: parsed.tags.length ? parsed.tags : defaults.tags ?? [],
      priority: parsed.priority ?? defaults.priority ?? 0,
      listId: parsed.listId ?? defaults.listId ?? null,
      kind: parsed.kind ?? defaults.kind ?? "flexible",
    };
  };

  const submit = () => {
    const draft = toDraft();
    if (!draft) return;
    const task = newTask(draft);
    addTask(task);
    if (task.day && task.time) placed(task.id);
    setText("");
    onAdded?.(task);
  };

  const list = parsed?.listId ? state.lists.find((l) => l.id === parsed.listId) : undefined;
  const chips: { key: string; label: string; color?: string }[] = [];
  if (parsed) {
    if (parsed.day) chips.push({ key: "day", label: `${fmtDay(parsed.day)}${parsed.time ? `, ${fmtTime(parsed.time)}` : ""}` });
    else if (parsed.time) chips.push({ key: "day", label: `Today, ${fmtTime(parsed.time)}` });
    if (parsed.duration) chips.push({ key: "dur", label: fmtDuration(parsed.duration) });
    if (parsed.deadline) chips.push({ key: "dl", label: `Due ${fmtDay(parsed.deadline)}` });
    if (list) chips.push({ key: "list", label: list.name, color: list.color });
    if (parsed.priority) chips.push({ key: "p", label: PRIORITY_NAMES[parsed.priority], color: PRIORITY_COLORS[parsed.priority] });
    if (parsed.kind === "fixed") chips.push({ key: "fixed", label: "Fixed" });
    for (const t of parsed.tags) chips.push({ key: `t-${t}`, label: `#${t}` });
  }

  return (
    <div>
      <form
        className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-transparent bg-sunken px-3 py-[7px] transition-colors duration-200 focus-within:border-line focus-within:bg-surface focus-within:shadow-[0_1px_3px_rgba(0,0,0,0.05)]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Icon name="plus" size={16} className="shrink-0 text-muted" />
        <input
          className="min-w-0 flex-1 bg-transparent py-1 text-ink outline-none placeholder:text-muted"
          placeholder={placeholder}
          value={text}
          autoFocus={autoFocus}
          enterKeyHint="done"
          onChange={(e) => setText(e.target.value)}
        />
        {parsed?.title && (
          <button
            type="button"
            className="shrink-0 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-medium text-muted hover:bg-hover hover:text-ink"
            onClick={() => {
              const draft = toDraft();
              setText("");
              ui.openNew(draft ?? undefined);
            }}
          >
            Details
          </button>
        )}
      </form>
      {chips.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5 px-1">
          {chips.map((c) => (
            <span
              key={c.key}
              className="rounded-[4px] px-1.5 py-[2px] text-[12px] font-medium"
              style={{
                color: c.color ?? "var(--accent)",
                background: `color-mix(in srgb, ${c.color ?? "var(--accent)"} 11%, transparent)`,
              }}
            >
              {c.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
