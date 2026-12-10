"use client";

import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store";
import { fmtTime, hm, parseYmd, todayYmd } from "@/lib/dates";
import { blocksOn } from "@/lib/home";
import { clockDay, clockDays } from "@/lib/madeFor";
import { FEELINGS, filterNotes, useNotes, type Note } from "@/lib/notes";
import type { AppState } from "@/lib/types";
import { Icon } from "./Icon";
import { ForPill, NoteComposer, NoteFeed, NotePost } from "./Notes";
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

const dayName = (day: string) => parseYmd(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const clockOf = (ms: number) => fmtTime(hm(new Date(ms)));

/** Your day by the clock: the day's blocks and your notes in time order, each note with what it was for. */
function DayByClock() {
  const state = useAppState();
  const now = useNow();
  const { notes } = useNotes();
  const days = clockDays(state, notes, now);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : days[days.length - 1];
  if (!day) return null;
  const d = clockDay(state, notes, day);
  const lists = new Map(state.lists.map((l) => [l.id, l]));

  return (
    <section className="mb-6 rounded-[var(--radius-lg)] border border-line bg-surface p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-[15px] font-semibold">Your day by the clock</h2>
        {days.length > 1 && (
          <div className="ml-auto flex gap-1" role="group" aria-label="Which day">
            {days.map((x) => (
              <button
                key={x}
                onClick={() => setPicked(x)}
                aria-pressed={x === day}
                className={`h-[28px] rounded-[8px] border px-2.5 text-[12.5px] ${x === day ? "border-transparent bg-accent-soft font-medium text-ink" : "border-line text-ink-2 hover:bg-hover"}`}
              >
                {dayName(x)}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-1 text-[12.5px] text-muted">
        {dayName(day)}: {d.notes} note{d.notes === 1 ? "" : "s"} and {d.blocks} block{d.blocks === 1 ? "" : "s"}.
        {d.notes > 0 && ` ${d.counts.while} written while doing something, ${d.counts.after} after finishing, ${d.counts.random} random.`} Every note sits at the minute you wrote it.
      </p>
      <div className="mt-3">
        {d.rows.map((r) => {
          const list = r.note?.space_id ? lists.get(r.note.space_id) : undefined;
          const long = !!r.note && open !== r.note.id && (r.note.body.split("\n").length > 4 || r.note.body.length > 320);
          return (
            <div key={r.block ? `b:${r.block.task.id}` : `n:${r.note!.id}`} className="grid min-h-[30px] grid-cols-[52px_18px_minmax(0,1fr)] gap-x-2.5 md:grid-cols-[62px_18px_minmax(0,1fr)]">
              <span className="pt-[5px] text-right text-[12px] tabular-nums text-muted">{clockOf(r.block ? r.block.start : Date.parse(r.note!.created_at))}</span>
              <span className="relative before:absolute before:bottom-0 before:left-[8px] before:top-0 before:w-[2px] before:bg-line" aria-hidden>
                <i
                  className={`absolute left-[3px] top-[8px] h-[12px] w-[12px] rounded-full border-2 border-surface ${r.block ? "bg-surface shadow-[0_0_0_1.5px_var(--line-strong)]" : ""}`}
                  style={r.note ? { background: list?.color ?? "var(--muted)" } : undefined}
                />
              </span>
              <div className="min-w-0 pb-3 pt-1">
                {r.block ? (
                  <div className="flex items-baseline gap-2 rounded-[8px] bg-sunken px-2.5 py-1.5 text-[13px] text-ink-2">
                    <b className="min-w-0 truncate font-medium text-ink">{r.block.task.title}</b>
                    <small className="ml-auto shrink-0 text-[12px] text-muted">
                      {clockOf(r.block.start)} to {clockOf(r.block.end)}
                    </small>
                  </div>
                ) : (
                  <div className="rounded-[10px] border border-line bg-surface px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ForPill f={r.noteFor!} />
                      {list && (
                        <span className="inline-flex items-center gap-[5px] text-[12px] text-muted">
                          <i className="h-[7px] w-[7px] rounded-full" style={{ background: list.color }} />
                          {list.name}
                        </span>
                      )}
                    </div>
                    {r.note!.body && (
                      <p
                        className="mt-1.5 whitespace-pre-wrap break-words text-[13.5px] leading-[1.45]"
                        style={long ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 4, overflow: "hidden" } : undefined}
                      >
                        {r.note!.body}
                      </p>
                    )}
                    {long && (
                      <button onClick={() => setOpen(r.note!.id)} className="mt-1 text-[12.5px] font-medium text-accent hover:underline">
                        Show all
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {!d.rows.length && <p className="py-2 text-[13px] text-muted">Nothing on the calendar and no notes this day.</p>}
      </div>
    </section>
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
          <DayByClock />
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
