"use client";

import { useMemo, useState } from "react";
import { findTime, setStatusMany, toggleDone, useAppState } from "@/lib/store";
import { fmtDay, todayYmd } from "@/lib/dates";
import { overdueSplit } from "@/lib/home";
import type { Task } from "@/lib/types";
import { Icon } from "./Icon";
import { ghostButton, outlineButton, primaryButton } from "./Sheet";
import { INBOX_COLOR, useNow, useUI } from "./ui";

/** Overdue in two halves: the few that still need a decision, and old blocks that come round again. */
export function OverdueView() {
  const state = useAppState();
  const ui = useUI();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const { matters, old } = useMemo(() => overdueSplit(state, today), [state, today]);
  const [showOld, setShowOld] = useState(false);
  const list = (t: Task) => state.lists.find((l) => l.id === t.listId);
  const routineCopies = old.filter((t) => t.routineId).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-[1100px] items-center gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-10 md:pb-5 md:pt-8">
        <button onClick={() => ui.go("home")} className="-ml-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Back to Home">
          <Icon name="left" size={18} />
        </button>
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[28px]">Overdue</h1>
        <span className="text-[13px] text-muted">{matters.length + old.length} in total</span>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-10 md:pb-10">
        <div className="mx-auto grid max-w-[1100px] grid-cols-1 gap-5 md:grid-cols-[1.2fr_0.8fr]">
          <section>
            <h2 className="mb-2.5 flex items-baseline gap-2 text-[14.5px] font-semibold">
              Still matters <span className="text-[12.5px] font-normal tabular-nums text-muted">{matters.length}</span>
            </h2>
            {matters.length === 0 && <p className="text-[13px] text-muted">Nothing. Everything overdue is an old block.</p>}
            <ul className="flex flex-col gap-2.5">
              {matters.map((t) => (
                <li key={t.id} className="relative rounded-[var(--radius-md)] border border-line bg-surface py-3 pl-4 pr-3 shadow-[0_1px_2px_rgba(26,22,16,0.05)]">
                  <span className="absolute bottom-3 left-0 top-3 w-[3px] rounded-full" style={{ background: list(t)?.color ?? INBOX_COLOR }} />
                  <button onClick={() => ui.openEdit(t.id)} className="block w-full text-left text-[14px] font-medium leading-snug text-ink">
                    {t.title}
                  </button>
                  <p className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-muted">
                    <span className="font-semibold text-danger">was {fmtDay(t.day ?? t.deadline!)}</span>
                    {list(t) && <span>{list(t)!.name}</span>}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button className={`${primaryButton} px-3 py-1.5 text-[12.5px]`} onClick={() => findTime(t.id)}>Plan it</button>
                    <button className={`${outlineButton} px-3 py-1.5 text-[12.5px]`} onClick={() => toggleDone(t.id)}>Done</button>
                    <button className={`${outlineButton} px-3 py-1.5 text-[12.5px]`} onClick={() => setStatusMany([t.id], "wont")}>Drop</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="self-start rounded-[var(--radius-lg)] border border-dashed border-line-strong bg-panel p-4 md:p-5">
            <p className="text-[12.5px] text-muted">Old blocks</p>
            <p className="font-display text-[32px] font-semibold leading-tight tabular-nums">{old.length}</p>
            <p className="text-[13px] text-ink-2">Routine blocks and repeat sessions whose time has passed. They come round again anyway.</p>
            {old.length > 0 && (
              <ul className="mt-2 list-disc pl-4 text-[13px] text-ink-2">
                {routineCopies > 0 && <li>{routineCopies} routine block{routineCopies === 1 ? "" : "s"}</li>}
                {old.length - routineCopies > 0 && <li>{old.length - routineCopies} repeat session{old.length - routineCopies === 1 ? "" : "s"}</li>}
              </ul>
            )}
            {old.length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-2">
                <button
                  className={primaryButton}
                  onClick={() => confirm(`Clear all ${old.length}? They go to Completed as Won't Do, so nothing is lost.`) && setStatusMany(old.map((t) => t.id), "wont")}
                >
                  Clear all {old.length}
                </button>
                <button className={outlineButton} onClick={() => setShowOld(!showOld)}>{showOld ? "Hide them" : "Look through them"}</button>
              </div>
            )}
            <p className="mt-2.5 text-[12px] text-muted">Cleared blocks go to Completed as Won&apos;t Do.</p>
            {showOld && (
              <ul className="mt-3 border-t border-line pt-2">
                {old.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-1">
                    <button onClick={() => ui.openEdit(t.id)} className="min-w-0 flex-1 truncate text-left text-[12.5px] text-ink-2 hover:text-ink">{t.title}</button>
                    <span className="shrink-0 text-[11.5px] text-muted">{fmtDay(t.day ?? t.deadline!)}</span>
                    <button onClick={() => setStatusMany([t.id], "wont")} className={`${ghostButton} px-1.5 py-0.5 text-[11.5px]`} aria-label={`Clear ${t.title}`}>
                      <Icon name="x" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
