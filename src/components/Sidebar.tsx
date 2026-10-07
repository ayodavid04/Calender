"use client";

import { useMemo } from "react";
import { saveFolder, useAppState } from "@/lib/store";
import { todayYmd } from "@/lib/dates";
import { countFor } from "@/lib/views";
import type { List, ViewId } from "@/lib/types";
import { Icon } from "./Icon";
import { useUI } from "./ui";

export type Place = "calendar" | ViewId;

const SMART: { view: ViewId; label: string; icon: Parameters<typeof Icon>[0]["name"] }[] = [
  { view: "today", label: "Today", icon: "sun" },
  { view: "tomorrow", label: "Tomorrow", icon: "sunrise" },
  { view: "next7", label: "Next 7 Days", icon: "week" },
  { view: "overdue", label: "Overdue", icon: "alert" },
  { view: "inbox", label: "Inbox", icon: "inbox" },
];

export function Sidebar({ current, onPick }: { current: Place; onPick: (p: Place) => void }) {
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
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm ${
        current === place ? "bg-accent-soft font-medium text-accent" : "hover:bg-surface-2"
      }`}
    >
      <span className="flex w-5 justify-center">{lead}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className={`text-xs ${tone === "danger" ? "text-danger" : "text-muted"}`}>{count}</span>}
    </button>
  );

  const listRow = (l: List) =>
    row(`list:${l.id}`, l.name, <span className="h-2.5 w-2.5 rounded-full" style={{ background: l.color }} />, counts[`list:${l.id}`]);

  const loose = state.lists.filter((l) => !l.folderId).sort((a, b) => a.order - b.order);

  return (
    <nav className="flex h-full flex-col gap-0.5 overflow-y-auto p-3">
      {row("calendar", "Calendar", <Icon name="calendar" />)}
      <div className="my-2 border-t border-line" />
      {SMART.map((s) => row(s.view, s.label, <Icon name={s.icon} />, counts[s.view], s.view === "overdue" ? "danger" : undefined))}

      <div className="mb-1 mt-4 flex items-center justify-between px-2.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Lists</span>
        <span className="flex gap-0.5">
          <button onClick={() => ui.openFolder()} className="rounded p-1 text-muted hover:bg-surface-2" aria-label="New folder" title="New folder">
            <Icon name="folder" size={15} />
          </button>
          <button onClick={() => ui.openList()} className="rounded p-1 text-muted hover:bg-surface-2" aria-label="New list" title="New list">
            <Icon name="plus" size={15} />
          </button>
        </span>
      </div>

      {[...state.folders].sort((a, b) => a.order - b.order).map((f) => {
        const lists = state.lists.filter((l) => l.folderId === f.id).sort((a, b) => a.order - b.order);
        return (
          <div key={f.id}>
            <div className="group flex items-center rounded-lg hover:bg-surface-2">
              <button
                onClick={() => saveFolder({ id: f.id, name: f.name, collapsed: !f.collapsed })}
                className="flex flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-sm"
              >
                <span className="flex w-5 justify-center text-muted">
                  <Icon name={f.collapsed ? "right" : "down"} size={15} />
                </span>
                <span className="flex-1 truncate font-medium">{f.name}</span>
              </button>
              <button onClick={() => ui.openFolder(f.id)} className="mr-1 rounded p-1 text-muted md:opacity-0 md:group-hover:opacity-100" aria-label={`Edit ${f.name}`}>
                <Icon name="edit" size={14} />
              </button>
            </div>
            {!f.collapsed && <div className="pl-4">{lists.map(listRow)}</div>}
          </div>
        );
      })}
      {loose.map(listRow)}

      <div className="my-2 border-t border-line" />
      {row("closed", "Completed", <Icon name="done" />)}
      <button
        onClick={() => ui.openSettings()}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2"
      >
        <span className="flex w-5 justify-center"><Icon name="settings" /></span>
        <span className="flex-1">Settings</span>
      </button>
    </nav>
  );
}
