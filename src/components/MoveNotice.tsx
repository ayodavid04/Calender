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
      className="anim-sheet fixed inset-x-3 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-40 md:inset-x-auto md:bottom-6 md:right-6 md:w-[380px]"
      role="status"
    >
      <div className="rounded-[var(--radius-lg)] bg-ink px-4 py-3 text-canvas shadow-[var(--shadow-float)]">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="flex-1 text-[13px] font-semibold">
            {moves.length ? `Moved ${moves.length === 1 ? moves[0].title : `${moves.length} tasks`}` : "Couldn't move it"}
          </span>
          {moves.length > 0 && (
            <button onClick={notice.undo} className="rounded-[var(--radius-sm)] px-2 py-1 text-[13px] font-semibold text-canvas underline decoration-canvas/40 underline-offset-2 hover:decoration-canvas">
              Undo
            </button>
          )}
          <button onClick={dismissNotice} className="rounded-[var(--radius-sm)] p-1 text-canvas/60 hover:text-canvas" aria-label="Dismiss">
            <Icon name="x" size={16} />
          </button>
        </div>

        <ul className="space-y-2">
          {moves.slice(0, 4).map((m) => (
            <li key={m.taskId} className="text-[13px]">
              <button className="text-left" onClick={() => ui.openEdit(m.taskId)}>
                <span className="font-medium">{m.title}</span>
                <span className="text-canvas/60"> to </span>
                <span className="font-semibold">
                  {fmtDay(m.to.day)} {fmtTime(m.to.time)}
                </span>
                <span className="block text-[12px] text-canvas/55">{m.reason}</span>
              </button>
            </li>
          ))}
          {moves.length > 4 && <li className="text-[12px] text-canvas/55">and {moves.length - 4} more</li>}
          {unplaced.map((u) => (
            <li key={u.taskId} className="flex items-start gap-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <span className="font-semibold text-[#ff9a85]">Doesn&apos;t fit: </span>
                <span className="font-medium">{u.title}</span>
                <span className="block text-[12px] text-canvas/55">{u.reason}</span>
              </div>
              <button
                onClick={() => {
                  ui.openEdit(u.taskId);
                  dismissNotice();
                }}
                className="shrink-0 rounded-[var(--radius-sm)] bg-canvas/10 px-2 py-1 text-[12px] font-medium hover:bg-canvas/20"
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
