"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { buildBrain, type BrainGraph, type BrainKind, type BrainNode } from "@/lib/brain";
import { todayYmd } from "@/lib/dates";
import { useNotes } from "@/lib/notes";
import { useSales } from "@/lib/sales";
import { useAppState } from "@/lib/store";
import { shortDay } from "@/lib/travinyx";
import { createBrain, dotColour, KIND_GROUPS, KINDS, readTheme, tone, type BrainEngine, type BrainLens, type BrainMode, type Theme } from "./brainEngine";
import type { Place } from "./Sidebar";
import { useUI } from "./ui";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a row in the panel says a dot is: a memory says what sort it is ("How you want things done"). */
const rowKind = (n: BrainNode) => (n.kind === "note" || n.kind === "memory" ? n.sort ?? KINDS[n.kind].say : KINDS[n.kind].say);
/** The pill at the top of the panel. A memory's sort is on the line under its title, so the pill says what it is. */
const pillKind = (n: BrainNode) => (n.kind === "note" ? n.sort ?? KINDS.note.say : KINDS[n.kind].say);

const INSIDE_TITLE: Partial<Record<BrainKind, string>> = {
  area: "In this space",
  core: "Your spaces",
  project: "Parts and tasks",
  part: "Tasks",
  market: "Firms",
  client: "Projects and notes",
  task: "Notes on it",
  routine: "Notes on it",
};

/** A cheap fingerprint of the graph: the picture is rebuilt only when a dot is added, removed or renamed. */
function fingerprint(g: BrainGraph) {
  let h = 5381;
  for (const n of g.nodes) {
    const s = `${n.id}\u0001${n.label}\u0002`;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return `${g.nodes.length}:${g.links.length}:${h}`;
}

/**
 * The Brain: everything in the planner as dots, with Claude's memory. The whole of it from the sidebar, or one
 * space's part of it from that space's Brain tab. `focus` opens one dot once it has grown in.
 */
export function BrainView({ space = null, section = null, focus = null }: { space?: string | null; section?: string | null; focus?: string | null }) {
  const state = useAppState();
  const { notes } = useNotes();
  const sales = useSales();
  const ui = useUI();
  const [today] = useState(() => todayYmd());
  const graph = useMemo(
    () => buildBrain({ state, notes, leads: sales.leads, log: sales.log, board: sales.board, today }, space),
    [state, notes, sales.leads, sales.log, sales.board, today, space],
  );
  const sig = useMemo(() => fingerprint(graph), [graph]);
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const kids = useMemo(() => {
    const m = new Map<string, BrainNode[]>();
    for (const n of graph.nodes) if (n.up) m.set(n.up, [...(m.get(n.up) ?? []), n]);
    return m;
  }, [graph]);
  const near = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const [a, b] of graph.links) {
      m.set(a, (m.get(a) ?? new Set()).add(b));
      m.set(b, (m.get(b) ?? new Set()).add(a));
    }
    return m;
  }, [graph]);

  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const engine = useRef<BrainEngine | null>(null);
  const graphRef = useRef(graph);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [mode, setMode] = useState<BrainMode>("brain");
  // In a space everything is one colour by space, so it's coloured by kind there.
  const [lens, setLens] = useState<BrainLens>(space ? "kind" : "space");
  const [depth, setDepth] = useState<1 | 2>(1);
  const [hidden, setHidden] = useState<{ areas: Set<string>; kinds: Set<string> }>({ areas: new Set(), kinds: new Set() });
  const [selId, setSelId] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<string[] | null>(null);
  const [touched, setTouched] = useState(false);
  const [allOf, setAllOf] = useState<string | null>(null);
  const live = useRef({ selId, q, mode, lens, depth, hidden });

  // The panel keeps the last dot while it slides away.
  if (selId && selId !== lastId) setLastId(selId);

  function clearSearch() {
    setQ("");
    setFound(null);
    engine.current?.setSearch("");
  }

  useEffect(() => {
    graphRef.current = graph;
    live.current = { selId, q, mode, lens, depth, hidden };
  });

  // The picture: made once, and again only when the dots themselves change.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const g = graphRef.current;
    const was = live.current;
    const e = createBrain(cv, g, { onSelect: setSelId, onTouch: () => setTouched(true) });
    engine.current = e;
    // For checking the layout from a test browser; never in the built app.
    if (process.env.NODE_ENV === "development") (window as unknown as { __brain?: BrainEngine }).__brain = e;
    e.setLens(was.lens);
    e.start();
    e.setMode(was.mode);
    e.setDepth(was.depth);
    if (was.hidden.areas.size || was.hidden.kinds.size) e.setHidden(was.hidden.areas, was.hidden.kinds);
    if (was.q) setFound(e.setSearch(was.q));
    const back = was.selId && g.nodes.some((n) => n.id === was.selId) ? was.selId : null;
    if (back) e.focus(back);
    else if (was.selId) setSelId(null);
    else {
      const first = section ? `sec:${section}` : focus;
      if (first && g.nodes.some((n) => n.id === first)) e.focus(first);
    }
    return () => {
      e.destroy();
      if (engine.current === e) engine.current = null;
    };
  }, [sig, section, focus]);

  // Light and dark: the planner's own colours, read again when the theme changes.
  useEffect(() => {
    const again = () => {
      setTheme(readTheme());
      engine.current?.retheme();
    };
    again();
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", again);
    const mo = new MutationObserver(again);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => {
      mq.removeEventListener("change", again);
      mo.disconnect();
    };
  }, []);

  // "/" finds, Escape closes what's open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el?.closest?.("input, textarea, select, [contenteditable='true']");
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        input.current?.focus();
      } else if (e.key === "Escape") {
        if (el === input.current) {
          clearSearch();
          input.current?.blur();
        } else if (typing) return;
        else if (live.current.selId) engine.current?.select(null);
        else if (live.current.q) clearSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function find(text: string) {
    setQ(text);
    const hits = engine.current?.setSearch(text) ?? [];
    setFound(text.trim().length < 2 ? null : hits);
    return hits;
  }
  function pickMode(m: BrainMode) {
    setMode(m);
    engine.current?.setMode(m);
  }
  function pickLens(l: BrainLens) {
    setLens(l);
    engine.current?.setLens(l);
  }
  function pickDepth(d: 1 | 2) {
    setDepth(d);
    engine.current?.setDepth(d);
  }
  function applyHidden(next: { areas: Set<string>; kinds: Set<string> }) {
    setHidden(next);
    engine.current?.setHidden(next.areas, next.kinds);
  }
  const isShown = (n: BrainNode) => n.kind === "core" || !(hidden.areas.has(n.area) || hidden.kinds.has(n.kind));
  /** Open a dot from the panel or the trail, showing its space or kind again if it was switched off. */
  function open(id: string) {
    const n = byId.get(id);
    if (!n) return;
    if (!isShown(n)) {
      const areas = new Set(hidden.areas);
      const kinds = new Set(hidden.kinds);
      areas.delete(n.area);
      kinds.delete(n.kind);
      applyHidden({ areas, kinds });
    }
    engine.current?.select(id);
  }
  function go(n: BrainNode) {
    const o = n.open;
    if (!o) return;
    if ("place" in o) ui.go(o.place as Place);
    else if ("task" in o) ui.openEdit(o.task);
    else ui.openRoutine(o.routine);
  }

  const th = theme;
  const paint = (c: string) => (th ? tone(th, c) : c);
  const areaColor = new Map(graph.areas.map((a) => [a.id, a.color]));
  // The same colour the picture gives the dot, for the lens and theme on now.
  const dotOf = (m: BrainNode) => (th ? dotColour(th, lens, m.kind, areaColor.get(m.area)) : "#8b95a1");

  /* ---------- the head: what's in it, the search and the legend ---------- */
  const countKind = (ks: BrainKind[]) => graph.nodes.filter((n) => ks.includes(n.kind)).length;
  const nNotes = countKind(["note"]);
  const nMem = countKind(["memory"]);
  const where = space ? byId.get(space)?.label ?? "this space" : null;
  const about =
    space && graph.nodes.length <= 1
      ? `Nothing in ${where} yet. Its notes, tasks and projects show up here as dots.`
      : `${plural(graph.nodes.length, "thing", "things")} and ${plural(graph.links.length, "link", "links")} ${where ? `in ${where}` : "from your planner"}: ${plural(nNotes, "note", "notes")}${
          nMem ? ` and ${plural(nMem, "of Claude's memories", "of Claude's memories")}` : ""
        }.${graph.memoryAt ? ` Claude's memory as of ${shortDay(graph.memoryAt.slice(0, 10), today)}.` : !space ? " Claude's memory shows up after the next sync from the laptop." : ""}`;
  const foundText = found == null ? "" : found.length ? `${plural(found.length, "match", "matches")}. Enter opens the first.` : "Nothing matches that.";
  const legendAreas = graph.areas.filter((a) => a.id !== "me");
  const legend =
    lens === "space" && !space ? (
      <>
        <h2>Spaces</h2>
        {legendAreas.map((a) => {
          const on = !hidden.areas.has(a.id);
          return (
            <button
              key={a.id}
              aria-pressed={on}
              onClick={() => {
                const areas = new Set(hidden.areas);
                if (on) areas.add(a.id);
                else areas.delete(a.id);
                applyHidden({ areas, kinds: hidden.kinds });
              }}
            >
              <i className="br-dot" style={{ background: paint(a.color) }} />
              {a.name}
              <span className="br-n">{graph.nodes.filter((n) => n.area === a.id).length}</span>
            </button>
          );
        })}
      </>
    ) : (
      <>
        <h2>Kinds</h2>
        {KIND_GROUPS.map(([name, ks, col]) => {
          const c = countKind(ks);
          if (!c) return null;
          const on = !ks.every((k) => hidden.kinds.has(k));
          return (
            <button
              key={name}
              aria-pressed={on}
              onClick={() => {
                const kinds = new Set(hidden.kinds);
                for (const k of ks) {
                  if (on) kinds.add(k);
                  else kinds.delete(k);
                }
                applyHidden({ areas: hidden.areas, kinds });
              }}
            >
              <i className="br-dot" style={{ background: paint(col) }} />
              {name}
              <span className="br-n">{c}</span>
            </button>
          );
        })}
      </>
    );

  /* ---------- the panel: the dot itself, its trail and its links ---------- */
  const n = lastId ? byId.get(lastId) ?? null : null;
  let panel: React.ReactNode = null;
  if (n) {
    const trail: BrainNode[] = [];
    let up = n.up ? byId.get(n.up) : undefined;
    for (let guard = 0; up && guard < 8; guard++) {
      trail.unshift(up);
      up = up.up ? byId.get(up.up) : undefined;
    }
    const inside = (kids.get(n.id) ?? []).filter(isShown);
    const insideIds = new Set(inside.map((m) => m.id));
    const other = [...(near.get(n.id) ?? [])].filter((id) => id !== n.up && !insideIds.has(id)).map((id) => byId.get(id)!).filter((m) => m && isShown(m));
    const meta =
      n.kind === "memory"
        ? [n.sort, n.when && `updated ${shortDay(n.when, today)}`]
        : n.kind === "note"
          ? [n.by && `by ${n.by}`, n.when && shortDay(n.when, today), n.feeling && `feeling ${n.feeling}`]
          : [n.meta, n.kind === "project" && n.when && `started ${shortDay(n.when, today)}`];
    const metaLine = meta.filter((x): x is string => !!x).join(" · ");
    let counts: [number, string][] = [];
    if (n.kind === "area" || n.kind === "core") {
      const mine = graph.nodes.filter((m) => m !== n && (n.kind === "core" || m.area === n.area));
      const c = (ks: BrainKind[]) => mine.filter((m) => ks.includes(m.kind)).length;
      counts = (
        [
          [c(["project", "client"]), "projects"],
          [c(["part"]), "parts"],
          [c(["task", "routine"]), "tasks and blocks"],
          [c(["note"]), "notes"],
          [c(["memory"]), "memories"],
          [c(["market"]), "markets"],
          [c(["firm"]), "firms"],
          [c(["skill"]), "skills"],
        ] as [number, string][]
      ).filter(([v]) => v);
    }
    const o = n.open;
    const openSay = !o
      ? null
      : "task" in o
        ? "Open the task"
        : "routine" in o
          ? "Edit the block"
          : o.place.startsWith("tx:")
            ? "Open in Travinyx"
            : o.place.startsWith("list:")
              ? n.kind === "note"
                ? "Open where it's written"
                : "Open the notes"
              : o.place.startsWith("tag:")
                ? `Show what's marked ${n.label}`
                : o.place === "journal"
                  ? "Open the journal"
                  : n.kind === "client"
                    ? "Open the client"
                    : "Open the project";
    const list = (title: string, arr: BrainNode[], key: string) => {
      if (!arr.length) return null;
      const sorted = [...arr].sort((a, b) => KINDS[b.kind].r - KINDS[a.kind].r || a.label.localeCompare(b.label));
      const all = allOf === key + n.id;
      const shown = all ? sorted : sorted.slice(0, 8);
      return (
        <section className="br-sec">
          <h3>
            {title} <span>{arr.length}</span>
          </h3>
          <div className="br-rows">
            {shown.map((m) => (
              <button key={m.id} onClick={() => open(m.id)}>
                <i className={`br-dot${KINDS[m.kind].shape === "ring" ? " br-hollow" : ""}`} style={{ background: dotOf(m), borderColor: dotOf(m) }} />
                <span className="br-t">{m.label}</span>
                <span className="br-k">{rowKind(m)}</span>
              </button>
            ))}
            {arr.length > shown.length && (
              <button className="br-more" onClick={() => setAllOf(key + n.id)}>
                Show all {arr.length}
              </button>
            )}
          </div>
        </section>
      );
    };
    const areaName = n.kind !== "core" && n.kind !== "area" ? graph.areas.find((a) => a.id === n.area)?.name : null;
    panel = (
      <>
        <div className="br-top">
          <nav className="br-crumb" aria-label="Where it sits">
            {trail.map((t) => (
              <span key={t.id}>
                <button onClick={() => open(t.id)}>{t.label}</button>
                <span aria-hidden>›</span>
              </span>
            ))}
            <span>{KINDS[n.kind].say}</span>
          </nav>
          <button className="br-close" aria-label="Close" onClick={() => engine.current?.select(null)}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="br-body">
          <span className="br-kind">
            <i style={{ background: dotOf(n) }} />
            {pillKind(n)}
            {areaName ? ` · ${areaName}` : ""}
          </span>
          <h2>{n.label}</h2>
          {metaLine && <p className="br-meta">{metaLine}</p>}
          {n.body && <div className={`br-text${n.kind === "memory" || n.kind === "skill" ? " br-quiet" : ""}`}>{n.body}</div>}
          {counts.length > 0 && (
            <div className="br-counts">
              {counts.map(([v, w]) => (
                <span key={w}>
                  <b>{v}</b> {w}
                </span>
              ))}
            </div>
          )}
          {openSay && (
            <div className="br-act">
              <button onClick={() => go(n)}>{openSay}</button>
            </div>
          )}
          <div className="br-depth">
            Show links
            <div className="br-seg" role="group" aria-label="How far to show links">
              <button aria-pressed={depth === 1} onClick={() => pickDepth(1)}>
                1 step
              </button>
              <button aria-pressed={depth === 2} onClick={() => pickDepth(2)}>
                2 steps
              </button>
            </div>
          </div>
          {list(INSIDE_TITLE[n.kind] ?? "Inside", inside, "in")}
          {list("Linked to", other, "ln")}
        </div>
      </>
    );
  }

  const Title = space ? "h2" : "h1";
  return (
    <section className={`br-wrap${selId ? " br-open" : ""}${space ? " br-inspace" : ""}`} aria-label="Brain">
      <canvas
        ref={canvas}
        className="br-canvas"
        tabIndex={0}
        aria-label="Graph of your spaces, projects, tasks, notes and Claude's memory. Use the search box or the list in the panel to move around without a mouse."
      />
      <div className="br-head">
        <Title>Brain</Title>
        <p className="br-about">{about}</p>
        <label className="br-search">
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m20 20-4.2-4.2" />
          </svg>
          <input
            ref={input}
            type="search"
            value={q}
            placeholder={space ? "Find a note, task or memory" : "Find a note, firm or memory"}
            autoComplete="off"
            aria-label="Find in the brain"
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const hits = find(e.currentTarget.value);
                if (hits[0]) {
                  e.currentTarget.blur();
                  open(hits[0]);
                }
              }
            }}
          />
          <kbd>/</kbd>
        </label>
        <p className="br-found" aria-live="polite">
          {foundText}
        </p>
        <div className="br-legend">{legend}</div>
      </div>
      <div className="br-tools">
        <div className="br-seg" role="group" aria-label="View">
          <button aria-pressed={mode === "brain"} onClick={() => pickMode("brain")}>
            Brain
          </button>
          <button aria-pressed={mode === "map"} onClick={() => pickMode("map")}>
            Map
          </button>
        </div>
        {!space && (
          <div className="br-seg" role="group" aria-label="Colour by">
            <button aria-pressed={lens === "space"} onClick={() => pickLens("space")}>
              Spaces
            </button>
            <button aria-pressed={lens === "kind"} onClick={() => pickLens("kind")}>
              Kinds
            </button>
          </div>
        )}
      </div>
      <p className={`br-hint${touched ? " br-gone" : ""}`}>
        {mode === "map" ? "Drag to move around. Scroll to zoom. Drag a dot and its links follow." : "Drag to turn it. Scroll to zoom. Click a dot to open it."}
      </p>
      <aside className={`br-panel${selId ? " br-on" : ""}`} aria-label="The dot you opened" inert={!selId}>
        {panel}
      </aside>
    </section>
  );
}
