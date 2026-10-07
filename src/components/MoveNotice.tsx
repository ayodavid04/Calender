"use client";

import { useEffect } from "react";
import { dismissNotice, useNotice } from "@/lib/store";
import { fmtDay, fmtTime } from "@/lib/dates";
import { Icon } from "./Icon";
import { useUI } from "./ui";

/** Tells the user what the app just moved, and why. Undo puts everything back. */
export function MoveNotice() {
  const notice = useNotice();
  const ui = useUI();

  // Moves fade away on their own; anything that didn't fit stays until dealt with.
  useEffect(() => {
    if (!notice || notice.result.unplaced.length) return;
    const id = setTimeout(dismissNotice, 15000);
    return () => clearTimeout(id);
  }, [notice]);

  if (!notice) return null;
  const { moves, unplaced } = notice.result;

  return (
    <div
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 md:inset-x-auto md:bottom-5 md:right-5 md:w-96"
      role="status"
    >
      <div className="rounded-xl border border-line bg-surface p-3 shadow-xl">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="flex-1 text-sm font-semibold">
            {moves.length ? `Moved ${moves.length === 1 ? moves[0].title : `${moves.length} tasks`}` : "Couldn't move it"}
          </span>
          {moves.length > 0 && (
            <button onClick={notice.undo} className="rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-accent-soft">
              Undo
            </button>
          )}
          <button onClick={dismissNotice} className="rounded-md p-1 text-muted hover:bg-surface-2" aria-label="Dismiss">
            <Icon name="x" size={16} />
          </button>
        </div>

        <ul className="space-y-1.5">
          {moves.slice(0, 4).map((m) => (
            <li key={m.taskId} className="text-sm">
              <button className="text-left" onClick={() => ui.openEdit(m.taskId)}>
                <span className="font-medium">{m.title}</span>
                <span className="text-muted"> to </span>
                <span className="font-medium text-accent">
                  {fmtDay(m.to.day)} {fmtTime(m.to.time)}
                </span>
                <span className="block text-xs text-muted">{m.reason}</span>
              </button>
            </li>
          ))}
          {moves.length > 4 && <li className="text-xs text-muted">and {moves.length - 4} more</li>}
          {unplaced.map((u) => (
            <li key={u.taskId} className="flex items-start gap-2 text-sm">
              <div className="min-w-0 flex-1">
                <span className="font-medium text-danger">Doesn&apos;t fit: </span>
                <span className="font-medium">{u.title}</span>
                <span className="block text-xs text-muted">{u.reason}</span>
              </div>
              <button
                onClick={() => {
                  ui.openEdit(u.taskId);
                  dismissNotice();
                }}
                className="shrink-0 rounded-md border border-line px-2 py-1 text-xs font-medium hover:bg-surface-2"
              >
                Sort it
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
