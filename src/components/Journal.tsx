"use client";

import { useMemo } from "react";
import { useAppState } from "@/lib/store";
import { fmtTime, todayYmd } from "@/lib/dates";
import { blocksOn } from "@/lib/home";
import { FEELINGS, filterNotes, useNotes, type Note } from "@/lib/notes";
import type { AppState } from "@/lib/types";
import { Icon } from "./Icon";
import { NoteComposer, NoteFeed, NotePost } from "./Notes";
import { Sheet } from "./Sheet";
import { useNow } from "./ui";

/** What today looked like, from the blocks and the session notes: the start of the night's entry. */
export function daySummary(state: AppState, today: string, notes: Note[], now: number): string {
  const blocks = blocksOn(state, today);
  const ended = blocks.filter((b) => b.end <= now);
  const done = blocks.filter((b) => b.task.status === "done").length;
  const missed = ended.filter((b) => b.task.status === "todo" && !b.task.routineId).map((b) => b.task.title);
  const sessions = notes.filter((n) => n.kind === "session" && n.created_at.slice(0, 10) === today);
  const feelings = [...new Set(sessions.map((n) => n.feeling).filter(Boolean))].map((f) => FEELINGS.find((x) => x.value === f)!.label.toLowerCase());
  // Counts what was ticked off in the app, so a block you did but didn't tick shows as not done.
  const parts = [
    blocks.length
      ? `${blocks.length} block${blocks.length === 1 ? "" : "s"} on your calendar today, ${done} ticked off.`
      : "Nothing was planned on the calendar today.",
  ];
  if (missed.length) parts.push(`Not done: ${missed.slice(0, 3).join(", ")}${missed.length > 3 ? ` and ${missed.length - 3} more` : ""}.`);
  if (sessions.length) parts.push(`${sessions.length} session note${sessions.length === 1 ? "" : "s"}${feelings.length ? ` (${feelings.join(", ")})` : ""}.`);
  return parts.join(" ");
}

/** Today's end-of-day entry, if written. */
export const dayEntry = (notes: Note[], today: string) => notes.find((n) => n.kind === "day" && n.day === today && n.author === "me");

function Tonight({ autoFocus, onPosted }: { autoFocus?: boolean; onPosted?: () => void }) {
  const state = useAppState();
  const now = useNow();
  const today = todayYmd(new Date(now));
  const { notes } = useNotes();
  const entry = dayEntry(notes, today);
  return (
    <div>
      <div className="mb-3 rounded-[var(--radius-md)] bg-sunken px-3.5 py-2.5">
        <p className="mb-0.5 text-[12px] text-muted">Today on your calendar</p>
        <p className="text-[13.5px] leading-relaxed">{daySummary(state, today, notes, now)}</p>
      </div>
      {entry ? (
        <NotePost note={entry} />
      ) : (
        <NoteComposer defaults={{ day: today }} types={["day"]} autoFocus={autoFocus} onPosted={onPosted} />
      )}
    </div>
  );
}

/** The journal: every night's entry and every session note, newest first. */
export function JournalView({ onMenu }: { onMenu: () => void }) {
  const { notes } = useNotes();
  const journalAt = useAppState().settings.journalAt ?? "22:30";
  const now = useNow();
  const evening = new Date(now).getHours() >= 18;
  const shown = useMemo(() => filterNotes(notes, { types: ["day", "session"], author: "me" }), [notes]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="px-4 pb-2 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pt-7">
        <div className="mx-auto flex max-w-[820px] items-center gap-2.5">
          <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-none md:text-[24px]">Journal</h1>
          <button onClick={onMenu} className="-mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Menu">
            <Icon name="menu" />
          </button>
        </div>
      </header>
      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-8 md:pb-10">
        <div className="mx-auto max-w-[820px]">
          <p className="mb-4 text-[13.5px] text-muted">
            How sessions went and how each day was, in your words. Claude writes them up underneath so the next agent gets it, feelings and all. Your words stay as you wrote them.
          </p>
          <section className="mb-6 rounded-[var(--radius-lg)] border border-line bg-surface p-4 md:p-5">
            <h2 className="text-[15px] font-semibold">{evening ? "Tonight" : "Today so far"}</h2>
            <p className="mb-3 mt-0.5 text-[12.5px] text-muted">
              Your end-of-day entry: how today went, in a few lines.{journalAt ? ` The planner asks for it at ${fmtTime(journalAt)}.` : ""}
            </p>
            <Tonight />
          </section>
          <NoteFeed notes={shown} showSpace empty="Your session notes and nights show up here." />
        </div>
      </div>
    </div>
  );
}

/** Opens by itself once at the journal time (night check), if today's entry isn't written. */
export function TonightSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Tonight" onClose={onClose} footer={<button onClick={onClose} className="ml-auto px-2 py-1 text-[13px] text-muted hover:text-ink">Not tonight</button>}>
      <Tonight autoFocus onPosted={onClose} />
    </Sheet>
  );
}
