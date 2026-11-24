"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "@/lib/store";
import { fmtDay } from "@/lib/dates";
import { useNotes, type Note } from "@/lib/notes";
import { projectColor } from "@/lib/projects";
import { Icon } from "./Icon";
import { useUI } from "./ui";

interface Hit {
  key: string;
  group: "Projects" | "Spaces" | "Tasks" | "Notes";
  label: string;
  sub?: string;
  lead: React.ReactNode;
  open: () => void;
}

const LIMIT = 6;

/** Search box in the top bar (Ctrl K): tasks, projects, spaces and notes, all from what's already on this device. */
export function SearchBox() {
  const state = useAppState();
  const ui = useUI();
  const { notes } = useNotes();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hits = useMemo<Hit[]>(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const has = (text: string | null | undefined) => {
      const t = (text ?? "").toLowerCase();
      return words.every((w) => t.includes(w));
    };
    const out: Hit[] = [];
    for (const p of (state.projects ?? []).filter((p) => has(p.name)).slice(0, 4))
      out.push({
        key: `p:${p.id}`,
        group: "Projects",
        label: p.name,
        lead: <span className="h-[9px] w-[9px] rounded-[3px]" style={{ background: projectColor(p, state.projects ?? []) }} />,
        open: () => ui.go(`project:${p.id}`),
      });
    for (const l of state.lists.filter((l) => has(l.name)).slice(0, 3))
      out.push({ key: `l:${l.id}`, group: "Spaces", label: l.name, lead: <span className="h-[9px] w-[9px] rounded-full" style={{ background: l.color }} />, open: () => ui.go(`list:${l.id}`) });
    const tasks = state.tasks
      .filter((t) => t.status !== "wont" && !t.routineId && has(`${t.title} ${t.notes}`))
      .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || ((a.day ?? "9") < (b.day ?? "9") ? 1 : -1))
      .slice(0, LIMIT);
    for (const t of tasks)
      out.push({
        key: `t:${t.id}`,
        group: "Tasks",
        label: t.title,
        sub: [t.status === "done" ? "Done" : "", t.day ? fmtDay(t.day) : ""].filter(Boolean).join(", "),
        lead: <Icon name="tasks" size={14} />,
        open: () => ui.openEdit(t.id),
      });
    const goNote = (n: Note) => (n.project_id ? ui.go(`project:${n.project_id}${n.part_id ? `/${n.part_id}` : ""}`) : n.space_id ? ui.go(`list:${n.space_id}`) : ui.go("journal"));
    for (const n of notes.filter((n) => has(`${n.title ?? ""} ${n.body} ${n.tidy ?? ""}`)).slice(0, LIMIT))
      out.push({
        key: `n:${n.id}`,
        group: "Notes",
        label: n.title || n.body.split("\n")[0] || "(picture)",
        sub: new Date(n.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
        lead: <Icon name="note" size={14} />,
        open: () => goNote(n),
      });
    return out;
  }, [q, state, notes, ui]);

  const choose = (h: Hit) => {
    h.open();
    setQ("");
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="relative w-full max-w-[460px]">
      <label className="flex h-9 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3 text-muted focus-within:border-accent">
        <Icon name="search" size={15} />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setAt(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setAt((a) => Math.min(hits.length - 1, a + 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setAt((a) => Math.max(0, a - 1)));
            else if (e.key === "Enter" && hits[at]) choose(hits[at]);
            else if (e.key === "Escape") (setQ(""), input.current?.blur());
          }}
          placeholder="Search notes, tasks, projects"
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
          aria-label="Search"
        />
        <kbd className="rounded-[6px] bg-sunken px-1.5 py-[1px] font-sans text-[11px] text-muted">Ctrl K</kbd>
      </label>
      {open && q.trim() && (
        <div className="absolute inset-x-0 top-[42px] z-40 max-h-[70vh] overflow-y-auto rounded-[var(--radius-lg)] border border-line bg-surface py-1.5 shadow-[var(--shadow-float)]">
          {hits.length === 0 && <p className="px-3.5 py-2 text-[13px] text-muted">Nothing found.</p>}
          {hits.map((h, i) => (
            <div key={h.key}>
              {(i === 0 || hits[i - 1].group !== h.group) && <p className="px-3.5 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">{h.group}</p>}
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(h)}
                onMouseEnter={() => setAt(i)}
                className={`flex w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-[13.5px] ${i === at ? "bg-hover" : ""}`}
              >
                <span className="flex w-4 shrink-0 justify-center text-muted">{h.lead}</span>
                <span className="min-w-0 flex-1 truncate">{h.label}</span>
                {h.sub && <span className="shrink-0 text-[12px] text-muted">{h.sub}</span>}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
