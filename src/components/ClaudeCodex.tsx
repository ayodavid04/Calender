"use client";

import { useMemo, useState } from "react";
import { parseYmd, todayYmd } from "@/lib/dates";
import { useShared } from "@/lib/shared";
import { learnedDays, subjects, type Subject } from "@/lib/sharedCore";
import { Icon } from "./Icon";
import { useNow } from "./ui";

const dayName = (day: string) => parseYmd(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

function Lines({ title, lines }: { title: string; lines: React.ReactNode[] }) {
  if (!lines.length) return null;
  return (
    <div className="mt-3.5">
      <h3 className="text-[12.5px] text-muted">{title}</h3>
      <ul className="divide-y divide-line">
        {lines.map((x, i) => (
          <li key={i} className="break-words py-[7px] text-[13.5px] leading-normal first:pt-1 last:pb-0">
            {x}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SubjectCard({ s, learnedTitle }: { s: Subject; learnedTitle: string }) {
  const [open, setOpen] = useState(false);
  const hasMore = s.now.length > 0 || s.next.length > 1 || s.more.length > 0;
  return (
    <section className="mb-[18px] break-inside-avoid rounded-[var(--radius-lg)] border border-line bg-surface p-4 md:p-5">
      <div className="flex items-center gap-2.5">
        <span className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold">{s.name}</h2>
        {hasMore && (
          <button
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label={`${open ? "Close" : "Open"} ${s.name}`}
            className="-my-2 -mr-2 px-2 py-2 text-[12.5px] font-medium text-accent hover:underline"
          >
            {open ? "Close" : "Open"}
          </button>
        )}
      </div>
      <Lines
        title={learnedTitle}
        lines={s.learned.map((l) => (
          <>
            <span className="mr-[7px] text-[12px] font-medium text-muted">{l.who}</span>
            {l.text}
          </>
        ))}
      />
      {open && <Lines title={s.asOf ? `Where we are (${s.asOf})` : "Where we are"} lines={s.now} />}
      <Lines title="Next" lines={open ? s.next : s.next.slice(0, 1)} />
      <Lines title="Waiting on you" lines={s.waiting} />
      {open && s.more.map((m) => <Lines key={m.title} title={m.title} lines={m.lines} />)}
    </section>
  );
}

/** What Claude and Codex each learned, what's next and what's waiting on David: a section for every subject. */
export function ClaudeCodexView({ onMenu }: { onMenu: () => void }) {
  const { files, status } = useShared();
  const today = todayYmd(new Date(useNow()));
  const days = useMemo(() => learnedDays(files).slice(0, 4), [files]);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : (days[0] ?? null);
  const list = useMemo(() => subjects(files, day), [files, day]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="px-4 pb-4 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-8 md:pt-7">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-2.5 gap-y-3">
          <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold leading-tight md:text-[24px]">Claude + Codex</h1>
          <button onClick={onMenu} className="-mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Menu">
            <Icon name="menu" />
          </button>
          {days.length > 0 && (
            <div className="flex w-full gap-1 md:order-none md:w-auto" role="group" aria-label="Which day">
              {[...days].reverse().map((d) => (
                <button
                  key={d}
                  onClick={() => setPicked(d)}
                  aria-pressed={d === day}
                  className={`h-[30px] whitespace-nowrap rounded-[8px] border px-2.5 text-[12.5px] ${d === day ? "border-transparent bg-accent-soft font-medium text-ink" : "border-line text-ink-2 hover:bg-hover"}`}
                >
                  {dayName(d)}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-8 md:pb-10">
        <div className="mx-auto max-w-[1120px]">
          {status === "offline" && <p className="mb-3 text-[13px] text-muted">Can&apos;t reach the cloud. This is the last copy on this device.</p>}
          {list.length > 0 ? (
            <div className="gap-[18px] lg:columns-2">
              {list.map((s) => (
                <SubjectCard key={s.key} s={s} learnedTitle={day === today ? "Learned today" : day ? `Learned ${dayName(day)}` : ""} />
              ))}
            </div>
          ) : (
            status !== "loading" && <p className="text-[13.5px] text-muted">Nothing here yet. It fills in when Claude or Codex saves a note on the laptop.</p>
          )}
        </div>
      </div>
    </div>
  );
}
