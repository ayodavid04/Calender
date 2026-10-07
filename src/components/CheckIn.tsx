"use client";

import { moveLater, setStatus, useAppState } from "@/lib/store";
import { addMinutes, fmtDay, fmtTime } from "@/lib/dates";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { INBOX_COLOR } from "./ui";

/** "Did you do it?" after a flexible task's time ends. Opened by the notification, or when the app is open. */
export function CheckIn({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const state = useAppState();
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task || task.status !== "todo") return null;
  const list = state.lists.find((l) => l.id === task.listId);

  const end = task.time ? addMinutes(task.time, task.duration) : null;

  return (
    <Sheet title="Did you do it?" onClose={onClose}>
      <div className="mb-5 flex items-start gap-3">
        <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
        <div>
          <div className="text-lg font-semibold">{task.title}</div>
          {task.day && task.time && end && (
            <div className="text-sm text-muted">
              {fmtDay(task.day)}, {fmtTime(task.time)} to {fmtTime(end)}
              {list ? ` · ${list.name}` : ""}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-2">
        <button
          onClick={() => {
            setStatus(task.id, "done");
            onClose();
          }}
          className="flex items-center justify-center gap-2 rounded-xl bg-accent py-3 font-semibold text-white"
        >
          <Icon name="check" /> Yes, done
        </button>
        <button
          onClick={() => {
            moveLater(task.id);
            onClose();
          }}
          className="flex items-center justify-center gap-2 rounded-xl border border-line py-3 font-semibold"
        >
          <Icon name="clock" /> Not done, move it
        </button>
        <button
          onClick={() => {
            setStatus(task.id, "wont");
            onClose();
          }}
          className="flex items-center justify-center gap-2 rounded-xl border border-line py-3 font-medium text-muted"
        >
          <Icon name="ban" /> Won&apos;t do it
        </button>
        <button onClick={onClose} className="py-2 text-sm text-muted hover:text-ink">
          Ask me later
        </button>
      </div>
    </Sheet>
  );
}
