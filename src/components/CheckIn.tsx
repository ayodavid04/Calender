"use client";

import { useState } from "react";
import { moveLater, setStatus, useAppState } from "@/lib/store";
import { addMinutes, fmtDay, fmtTime } from "@/lib/dates";
import { forFields } from "@/lib/madeFor";
import { addNote, type Feeling } from "@/lib/notes";
import { Icon } from "./Icon";
import { FeelingChips } from "./Notes";
import { Sheet } from "./Sheet";
import { INBOX_COLOR } from "./ui";

/**
 * "Did you do it?" after a flexible task's time ends. Opened by the notification, or when the app is open.
 * It also takes one line on how it went: that becomes a session note in the task's space, linked to it.
 */
export function CheckIn({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const state = useAppState();
  const task = state.tasks.find((t) => t.id === taskId);
  const [line, setLine] = useState("");
  const [feeling, setFeeling] = useState<Feeling | null>(null);
  if (!task || task.status !== "todo") return null;
  const list = state.lists.find((l) => l.id === task.listId);

  const end = task.time ? addMinutes(task.time, task.duration) : null;

  /** Keep the line (and feeling), if there is one, as a session note. */
  const keepNote = () => {
    if (!line.trim() && !feeling) return;
    addNote({
      kind: "session",
      body: line.trim(),
      feeling,
      task_id: task.id,
      space_id: task.listId,
      project_id: task.projectId ?? null,
      part_id: task.featureId ?? null,
      // Written in the check after a block: After finishing it.
      ...forFields("after", { id: task.id, title: task.title }),
    });
  };
  const answer = (act: () => void) => {
    keepNote();
    act();
    onClose();
  };

  return (
    <Sheet title="Did you do it?" onClose={onClose}>
      <div className="mb-4 flex items-start gap-3">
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

      <textarea
        value={line}
        onChange={(e) => setLine(e.target.value)}
        rows={2}
        placeholder="How did it go? One line is plenty (optional)"
        className="mb-2 block w-full resize-none rounded-[var(--radius-md)] border border-line-strong bg-surface px-3 py-2 text-[14px] leading-[20px] outline-none placeholder:text-muted focus:border-accent"
      />
      <div className="mb-4">
        <FeelingChips value={feeling} onChange={setFeeling} />
      </div>

      <div className="grid gap-1.5">
        <button
          onClick={() => answer(() => setStatus(task.id, "done"))}
          className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-accent py-3 text-[14px] font-semibold text-accent-ink transition hover:brightness-110"
        >
          <Icon name="check" size={17} /> Yes, done
        </button>
        <button
          onClick={() => answer(() => moveLater(task.id))}
          className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-sunken py-3 text-[14px] font-semibold text-ink transition-colors hover:bg-hover"
        >
          <Icon name="clock" size={17} /> Not done, move it
        </button>
        <button
          onClick={() => answer(() => setStatus(task.id, "wont"))}
          className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] py-3 text-[14px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <Icon name="ban" size={17} /> Won&apos;t do it
        </button>
        <button onClick={() => answer(() => undefined)} className="py-1.5 text-[13px] text-muted hover:text-ink">
          Ask me later
        </button>
      </div>
      {(line.trim() || feeling) && <p className="mt-2 text-center text-[12px] text-muted">Your line goes into {list ? list.name : "the journal"} as a session note.</p>}
    </Sheet>
  );
}
