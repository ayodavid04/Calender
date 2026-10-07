"use client";

import { useEffect, useMemo, useState } from "react";
import { saveSettings, useAppState } from "@/lib/store";
import { cloudEnabled, initSync, useSync } from "@/lib/sync";
import { registerServiceWorker } from "@/lib/push";
import { toDate } from "@/lib/dates";
import type { ViewId } from "@/lib/types";
import { CalendarView } from "./CalendarView";
import { CheckIn } from "./CheckIn";
import { Icon } from "./Icon";
import { FolderEditor, ListEditor } from "./ListEditor";
import { Login } from "./Login";
import { SettingsEditor } from "./Settings";
import { MoveNotice } from "./MoveNotice";
import { QuickAdd } from "./QuickAdd";
import { Sheet } from "./Sheet";
import { Sidebar, type Place } from "./Sidebar";
import { TaskEditor } from "./TaskEditor";
import { TaskList } from "./TaskList";
import { UIContext, useNow, usePref, type Draft, type UI } from "./ui";

type Modal =
  | { type: "task"; id?: string; draft?: Draft }
  | { type: "list"; id?: string }
  | { type: "folder"; id?: string }
  | { type: "quick"; defaults?: Draft }
  | { type: "settings" }
  | { type: "checkin"; id: string }
  | null;

const ASK_WINDOW_MS = 12 * 60 * 60 * 1000;

/** A tapped "Did you do it?" notification opens the app at /?checkin=<task id>. */
function checkinFromUrl(url: string): string | null {
  return new URL(url, window.location.origin).searchParams.get("checkin");
}

export default function App() {
  useEffect(() => {
    initSync();
    registerServiceWorker();
  }, []);
  const sync = useSync();

  if (cloudEnabled && sync.status === "starting") return <div className="h-dvh" />;
  if (cloudEnabled && !sync.session) return <Login />;
  return <Planner />;
}

function Planner() {
  const state = useAppState();
  const now = useNow();
  const [place, setPlace] = usePref<Place>("place", "calendar");
  const [lastView, setLastView] = usePref<ViewId>("lastView", "today");
  const [modal, setModal] = useState<Modal>(() => {
    const id = checkinFromUrl(window.location.href);
    return id ? { type: "checkin", id } : null;
  });
  const [drawer, setDrawer] = useState(false);
  const [asked, setAsked] = useState<string[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem("planner:asked") ?? "[]");
    } catch {
      return [];
    }
  });

  // Keep the reminder server's idea of "3pm" in step with wherever the user is.
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== state.settings.timeZone) saveSettings({ timeZone: tz });
  }, [state.settings.timeZone]);

  // Clear ?checkin= from the address bar once it's been read.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", "/");
  }, []);

  // A notification tapped while the app is already open.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== "open") return;
      const id = checkinFromUrl(e.data.url);
      if (id) setModal({ type: "checkin", id });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  const markAsked = (id: string) => {
    const next = [...asked, id];
    setAsked(next);
    try {
      sessionStorage.setItem("planner:asked", JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  // Flexible tasks whose time ended recently and haven't been answered: ask about the oldest.
  const pendingCheckin = useMemo(() => {
    if (!state.settings.askAfter) return null;
    const ended = state.tasks
      .filter((t) => t.status === "todo" && t.kind === "flexible" && t.day && t.time && !asked.includes(t.id))
      .map((t) => ({ id: t.id, end: toDate(t.day!, t.time).getTime() + t.duration * 60000 }))
      .filter((t) => t.end <= now && t.end > now - ASK_WINDOW_MS)
      .sort((a, b) => a.end - b.end);
    return ended[0]?.id ?? null;
  }, [state.tasks, state.settings.askAfter, asked, now]);

  // A deleted list can leave the saved place pointing at nothing.
  const safePlace: Place =
    place.startsWith("list:") && !state.lists.some((l) => `list:${l.id}` === place) ? "today" : place;

  const ui = useMemo<UI>(
    () => ({
      openNew: (draft) => setModal({ type: "task", draft }),
      openEdit: (id) => setModal({ type: "task", id }),
      openList: (id) => setModal({ type: "list", id }),
      openFolder: (id) => setModal({ type: "folder", id }),
      openQuickAdd: (defaults) => setModal({ type: "quick", defaults }),
      openSettings: () => setModal({ type: "settings" }),
    }),
    [],
  );

  const pick = (p: Place) => {
    setPlace(p);
    if (p !== "calendar") setLastView(p);
    setDrawer(false);
  };

  const close = () => setModal(null);
  // A check-in for a task that's since been answered elsewhere (e.g. on the other device) shows nothing.
  const staleCheckin = modal?.type === "checkin" && !state.tasks.some((t) => t.id === modal.id && t.status === "todo");
  const onCalendar = safePlace === "calendar";

  return (
    <UIContext.Provider value={ui}>
      <div className="flex h-dvh overflow-hidden">
        <aside className="hidden w-64 shrink-0 border-r border-line bg-surface md:block">
          <div className="flex items-center justify-between px-5 pb-1 pt-5">
            <span className="text-lg font-semibold">Planner</span>
            <button
              onClick={() => ui.openNew()}
              className="rounded-lg bg-accent p-1.5 text-white hover:opacity-90"
              aria-label="New task"
            >
              <Icon name="plus" size={16} />
            </button>
          </div>
          <Sidebar current={safePlace} onPick={pick} />
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          {onCalendar ? (
            <CalendarView onMenu={() => setDrawer(true)} />
          ) : (
            <TaskList view={safePlace as ViewId} onMenu={() => setDrawer(true)} />
          )}
        </main>

        {/* Phone tab bar */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          <TabButton active={onCalendar} label="Calendar" icon="calendar" onClick={() => pick("calendar")} />
          <button
            onClick={() => ui.openQuickAdd()}
            className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-white shadow-lg"
            aria-label="Add task"
          >
            <Icon name="plus" size={22} />
          </button>
          <TabButton active={!onCalendar} label="Tasks" icon="tasks" onClick={() => pick(lastView)} />
        </nav>

        {drawer && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
            <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-surface pt-[env(safe-area-inset-top)] shadow-xl">
              <div className="px-5 pb-1 pt-4 text-lg font-semibold">Planner</div>
              <Sidebar current={safePlace} onPick={pick} />
            </div>
          </div>
        )}

        <MoveNotice />

        {modal?.type === "task" &&<TaskEditor key={modal.id ?? "new"} taskId={modal.id} draft={modal.draft} onClose={close} />}
        {modal?.type === "list" && <ListEditor listId={modal.id} onClose={close} />}
        {modal?.type === "folder" && <FolderEditor folderId={modal.id} onClose={close} />}
        {modal?.type === "settings" && <SettingsEditor onClose={close} />}
        {modal?.type === "checkin" && (
          <CheckIn
            taskId={modal.id}
            onClose={() => {
              markAsked(modal.id);
              close();
            }}
          />
        )}
        {(!modal || staleCheckin) && !drawer && pendingCheckin && <CheckIn key={pendingCheckin} taskId={pendingCheckin} onClose={() => markAsked(pendingCheckin)} />}
        {modal?.type === "quick" && (
          <Sheet title="Add task" onClose={close}>
            <QuickAdd autoFocus defaults={modal.defaults} onAdded={close} />
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Try: <span className="text-ink">Dentist fri 2pm @fixed</span>,{" "}
              <span className="text-ink">Cold calls tomorrow 10am 2h ~trav !high</span>,{" "}
              <span className="text-ink">Finish site by Friday #web</span>
            </p>
          </Sheet>
        )}
      </div>
    </UIContext.Provider>
  );
}

function TabButton({ active, label, icon, onClick }: { active: boolean; label: string; icon: "calendar" | "tasks"; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`flex w-24 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-accent" : "text-muted"}`}>
      <Icon name={icon} size={22} />
      {label}
    </button>
  );
}
