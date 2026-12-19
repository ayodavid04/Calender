"use client";

import { useMemo } from "react";
import { saveFolder, useAppState } from "@/lib/store";
import { fmtTime, hm, todayYmd } from "@/lib/dates";
import { countFor, tagCounts } from "@/lib/views";
import { cloudEnabled, useSync } from "@/lib/sync";
import type { List, ViewId } from "@/lib/types";
import { Icon } from "./Icon";
import { isMsg, type MsgPlace } from "./Messages";
import { useUI } from "./ui";

/** The Clients screen: all projects, one client, or one project. */
export type CrmPlace = "projects" | `client:${string}` | `project:${string}`;
/** `tx:...` is the Travinyx dashboard: "tx:overview", "tx:markets/h2", "tx:ready/<lead id>"... */
export type Place = "home" | "calendar" | "routines" | "matrix" | "focus" | "journal" | "shared" | "jobs" | `tx:${string}` | BrainPlace | CrmPlace | MsgPlace | ViewId;

/** The Brain, or the Brain opened at one dot ("brain:<id>", e.g. a space's id). */
export type BrainPlace = "brain" | `brain:${string}`;
export const isBrain = (p: string): p is BrainPlace => p === "brain" || p.startsWith("brain:");

export const isCrm = (p: Place): p is CrmPlace => p === "projects" || p.startsWith("client:") || p.startsWith("project:");

/** Which of the main screens a place belongs to. Lists, tags and Completed sit with Projects. */
export type Mode = "home" | "calendar" | "priorities" | "journal" | "messages" | "crm" | "tasks";
export const modeOf = (p: Place): Mode =>
  p === "home" || p === "overdue" || p === "focus"
    ? "home"
    : p === "calendar"
      ? "calendar"
      : p === "matrix"
        ? "priorities"
        : p === "journal"
          ? "journal"
        : isMsg(p)
          ? "messages"
          : isCrm(p)
            ? "crm"
            : "tasks";

/** The number on the Messages button: people waiting on a reply. */
export function Badge({ n, className = "" }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={`absolute flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold tabular-nums text-accent-ink ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

type IconName = Parameters<typeof Icon>[0]["name"];

const SMART: { view: ViewId; label: string; icon: IconName }[] = [
  { view: "today", label: "Today", icon: "sun" },
  { view: "tomorrow", label: "Tomorrow", icon: "sunrise" },
  { view: "next7", label: "Next 7 Days", icon: "week" },
  { view: "events", label: "Events", icon: "calendar" },
  { view: "inbox", label: "Inbox", icon: "inbox" },
  { view: "overdue", label: "Overdue", icon: "alert" },
];

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[7px] bg-accent text-accent-ink"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <Icon name="calendar" size={Math.round(size * 0.58)} />
    </span>
  );
}

/** The slim strip on the far left: Home, Calendar, Priorities and Projects. */
export function Rail({ mode, onPick, lastCrm }: { mode: Mode; onPick: (p: Place) => void; lastCrm: CrmPlace }) {
  const ui = useUI();
  const item = (active: boolean, label: string, icon: IconName, onClick: () => void, badge = 0) => (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] transition-colors duration-200 ${
        active ? "bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.07)]" : "text-muted hover:bg-hover hover:text-ink"
      }`}
    >
      <Icon name={icon} size={19} />
      <Badge n={badge} className="-right-0.5 -top-0.5" />
    </button>
  );

  return (
    <nav className="hidden w-[60px] shrink-0 flex-col items-center gap-1.5 border-r border-line bg-rail py-4 md:flex">
      {item(mode === "home", "Home", "home", () => onPick("home"))}
      {item(mode === "calendar", "Calendar", "calendar", () => onPick("calendar"))}
      {item(mode === "priorities", "Priorities", "grid", () => onPick("matrix"))}
      {item(mode === "crm" || mode === "tasks", "Projects", "briefcase", () => onPick(lastCrm))}
      <div className="flex-1" />
      <button
        onClick={() => ui.openNew()}
        title="New task"
        aria-label="New task"
        className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-ink transition-transform duration-300 hover:scale-105"
      >
        <Icon name="plus" size={18} />
      </button>
      {item(false, "Settings", "settings", () => ui.openSettings())}
    </nav>
  );
}

/** Smart lists, folders and lists. Desktop panel and the phone drawer. */
export function ListNav({ current, onPick }: { current: Place; onPick: (p: Place) => void }) {
  const state = useAppState();
  const ui = useUI();
  const today = todayYmd();
  const counts = useMemo(() => {
    const views: ViewId[] = [...SMART.map((s) => s.view), ...state.lists.map((l) => `list:${l.id}` as ViewId)];
    return Object.fromEntries(views.map((v) => [v, countFor(v, state, today)]));
  }, [state, today]);

  const row = (place: Place, label: React.ReactNode, lead: React.ReactNode, count?: number, tone?: "danger") => (
    <button
      key={place}
      onClick={() => onPick(place)}
      className={`group flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-[7px] text-left text-[13.5px] transition-colors duration-150 ${
        current === place ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink"
      }`}
    >
      <span className={`flex w-[18px] justify-center ${current === place ? "text-accent" : "text-muted"}`}>{lead}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className={`text-[12px] tabular-nums ${tone === "danger" ? "text-danger" : "text-muted"}`}>{count}</span>}
    </button>
  );

  const dot = (l: List) => <span className="h-[9px] w-[9px] rounded-full" style={{ background: l.color }} />;
  const listRow = (l: List) => row(`list:${l.id}`, l.name, dot(l), counts[`list:${l.id}`]);
  const tags = useMemo(() => tagCounts(state), [state]);
  const loose = state.lists.filter((l) => !l.folderId).sort((a, b) => a.order - b.order);

  return (
    <nav className="thin-scroll flex h-full flex-col overflow-y-auto px-3 pb-3">
      <div className="space-y-px">
        {SMART.map((s) => row(s.view, s.label, <Icon name={s.icon} size={16} />, counts[s.view], s.view === "overdue" ? "danger" : undefined))}
        {row("routines", "Routines", <Icon name="repeat" size={16} />, (state.routines ?? []).filter((r) => r.active).length)}
        {row("matrix", "Eisenhower", <Icon name="flag" size={16} />)}
        {row("focus", "Focus", <Icon name="clock" size={16} />)}
      </div>

      <div className="mb-1 mt-6 flex items-center justify-between pl-2.5 pr-1">
        <span className="text-[12px] font-medium text-muted">Lists</span>
        <span className="flex">
          <button onClick={() => ui.openFolder()} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="New folder" title="New folder">
            <Icon name="folder" size={14} />
          </button>
          <button onClick={() => ui.openList()} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="New list" title="New list">
            <Icon name="plus" size={14} />
          </button>
        </span>
      </div>

      <div className="space-y-px">
        {[...state.folders].sort((a, b) => a.order - b.order).map((f) => {
          const lists = state.lists.filter((l) => l.folderId === f.id).sort((a, b) => a.order - b.order);
          return (
            <div key={f.id}>
              <div className="group flex items-center rounded-[var(--radius-sm)] hover:bg-hover">
                <button
                  onClick={() => saveFolder({ id: f.id, name: f.name, collapsed: !f.collapsed })}
                  className="flex flex-1 items-center gap-2.5 px-2.5 py-[7px] text-left text-[13.5px] text-ink-2"
                  aria-expanded={!f.collapsed}
                >
                  <span className="flex w-[18px] justify-center text-muted">
                    <Icon name={f.collapsed ? "right" : "down"} size={14} />
                  </span>
                  <span className="flex-1 truncate">{f.name}</span>
                </button>
                <button
                  onClick={() => ui.openFolder(f.id)}
                  className="mr-1 rounded-[var(--radius-sm)] p-1 text-muted hover:text-ink md:opacity-0 md:group-hover:opacity-100"
                  aria-label={`Edit ${f.name}`}
                >
                  <Icon name="edit" size={13} />
                </button>
              </div>
              {!f.collapsed && <div className="ml-[17px] space-y-px border-l border-line pl-1.5">{lists.map(listRow)}</div>}
            </div>
          );
        })}
        {loose.map(listRow)}
      </div>

      {tags.length > 0 && (
        <>
          <div className="mb-1 mt-6 pl-2.5">
            <span className="text-[12px] font-medium text-muted">Tags</span>
          </div>
          <div className="space-y-px">
            {tags.map(([tag, n]) => row(`tag:${tag}`, tag, <span className="text-[13px] font-medium">#</span>, n))}
          </div>
        </>
      )}

      <div className="flex-1" />
      <div className="mt-6 space-y-px">{row("closed", "Completed", <Icon name="done" size={16} />)}</div>
      <SyncLine />
    </nav>
  );
}

export function SyncLine() {
  const sync = useSync();
  const at = sync.lastSynced ? fmtTime(hm(new Date(sync.lastSynced))) : null;
  const text = !cloudEnabled
    ? "Saved on this device"
    : {
        syncing: "Syncing",
        synced: at ? `Synced at ${at}` : "Synced",
        offline: at ? `Can't reach the cloud, trying again. Last synced ${at}` : "Can't reach the cloud, trying again",
      }[sync.status as string];
  if (!text) return null;
  return (
    <div className="mt-2 flex items-center gap-2 px-2.5 text-[11.5px] text-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${sync.status === "offline" ? "bg-warn" : cloudEnabled ? "bg-[#3f9b6e]" : "bg-line-strong"}`} />
      {text}
    </div>
  );
}
