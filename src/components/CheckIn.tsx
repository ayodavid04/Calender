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
        <span className="mt-[9px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: list?.color ?? INBOX_COLOR }} />
        <div>
          <div className="font-display text-[19px] font-semibold">{task.title}</div>
          {task.day && task.time && end && (
            <div className="text-[13px] text-muted">
              {fmtDay(task.day)}, {fmtTime(task.time)} to {fmtTime(end)}
              {list ? ` · ${list.name}` : ""}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-1.5">
        <button
          onClick={() => {
            setStatus(task.id, "done");
            onClose();
          }}
          className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-accent py-3 text-[14px] font-semibold text-accent-ink transition hover:brightness-110"
        >
          <Icon name="check" size={17} /> Yes, done
        </button>
        <button
          onClick={() => {
            moveLater(task.id);
            onClose();
          }}
          className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-sunken py-3 text-[14px] font-semibold text-ink transition-colors hover:bg-hover"
        >
          <Icon name="clock" size={17} /> Not done, move it
        </button>
        <button
          onClick={() => {
            setStatus(task.id, "wont");
            onClose();
          }}
          className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] py-3 text-[14px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <Icon name="ban" size={17} /> Won&apos;t do it
        </button>
        <button onClick={onClose} className="py-1.5 text-[13px] text-muted hover:text-ink">
          Ask me later
        </button>
      </div>
    </Sheet>
  );
}
