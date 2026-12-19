"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { acknowledge, saveSettings, syncRoutines, syncWaiting, useAppState } from "@/lib/store";
import { flushHistory } from "@/lib/history";
import { cloudEnabled, initSync, useSync } from "@/lib/sync";
import { registerServiceWorker, reloadWhenUpdated, resavePushSubscription } from "@/lib/push";
import { toDate, todayYmd } from "@/lib/dates";
import { noteTarget } from "@/lib/home";
import { useNotes } from "@/lib/notes";
import type { ViewId } from "@/lib/types";
import { CalendarView, type Jump } from "./CalendarView";
import { CheckIn } from "./CheckIn";
import { ClientEditor, ClientView, CrmNav } from "./Clients";
import { Icon } from "./Icon";
import { MessagesNav, MessagesView, ThreadView, isMsg } from "./Messages";
import { FolderEditor, ListEditor } from "./ListEditor";
import { Login } from "./Login";
import { SettingsEditor } from "./Settings";
import { RoutineEditor, RoutinesView } from "./Routines";
import { FocusBar, FocusView } from "./Focus";
import { HomeView } from "./Home";
import { MatrixView } from "./Matrix";
import { OverdueView } from "./Overdue";
import { MoveNotice } from "./MoveNotice";
import { ProjectEditor, ProjectsHome, ProjectView } from "./Projects";
import { QuickAdd } from "./QuickAdd";
import { Segmented, Sheet } from "./Sheet";
import { Badge, isBrain, isCrm, modeOf, type CrmPlace, type Place } from "./Sidebar";
import { SpaceView } from "./Space";
import { BrainView } from "./Brain";
import { TravinyxNav, TravinyxView, isTx } from "./Travinyx";
import { flatSections, parseSpacePlace } from "@/lib/spaces";
import { ClaudeCodexView } from "./ClaudeCodex";
import { JobsView } from "./Jobs";
import { JournalView, TonightSheet, dayEntry } from "./Journal";
import { NoteComposer } from "./Notes";
import { SearchBox } from "./Search";
import { CalendarPanel } from "./CalendarPanel";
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
  | { type: "routine"; id?: string }
  | { type: "event"; draft?: Draft }
  | { type: "client"; id?: string }
  | { type: "project"; id?: string; clientId?: string }
  | { type: "note" }
  | null;


const ASK_WINDOW_MS = 12 * 60 * 60 * 1000;

/** A tapped "Did you do it?" notification opens the app at /?checkin=<task id>. */
function checkinFromUrl(url: string): string | null {
  return new URL(url, window.location.origin).searchParams.get("checkin");
}

/** A tapped constant reminder opens /?ack=<task id>: that means "got it", so the nagging stops. */
function ackFromUrl(url: string): string | null {
  return new URL(url, window.location.origin).searchParams.get("ack");
}

/** A tapped "New DM from..." opens /?dm=<thread id> on that conversation. */
function dmFromUrl(url: string): string | null {
  return new URL(url, window.location.origin).searchParams.get("dm");
}

export default function App() {
  useEffect(() => {
    initSync();
    registerServiceWorker();
    reloadWhenUpdated();
  }, []);
  const sync = useSync();
  const signedIn = !!sync.session;
  useEffect(() => {
    if (signedIn) void resavePushSubscription();
  }, [signedIn]);

  if (cloudEnabled && sync.status === "starting") return <div className="h-dvh" />;
  if (cloudEnabled && !sync.session) return <Login />;
  return <Planner />;
}

function Planner() {
  const state = useAppState();
  const now = useNow();
  // Always open on Home, unless a message notification was tapped.
  const [place, setPlaceState] = useState<Place>(() => {
    const dm = dmFromUrl(window.location.href);
    return dm ? `dm:${dm}` : "home";
  });
  // Back from a conversation goes to the list it was opened from.
  const [lastMsgList, setLastMsgList] = useState<Place>("messages");
  const [, setLastView] = usePref<ViewId>("lastView", "today");
  const [lastCrm, setLastCrm] = usePref<CrmPlace>("lastCrm", "projects");
  const [modal, setModal] = useState<Modal>(() => {
    const id = checkinFromUrl(window.location.href);
    if (id) return { type: "checkin", id };
    // The "Add task" home screen icon opens /?add straight onto the add box.
    return new URL(window.location.href).searchParams.has("add") ? { type: "quick" } : null;
  });
  const [drawer, setDrawer] = useState(false);
  const [shownDay, setShownDay] = useState(() => todayYmd());
  const [jump, setJump] = useState<Jump | null>(null);
  const [asked, setAsked] = useState<string[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem("planner:asked") ?? "[]");
    } catch {
      return [];
    }
  });

  // Routines keep two weeks of slots on the calendar; top them up when the app opens and each new day.
  const day = todayYmd(new Date(now));
  useEffect(() => {
    syncRoutines();
    // Waiting: release tasks whose blocker is done, and put due "Chase X" to-dos on today.
    syncWaiting();
    void flushHistory();
  }, [day]);

  // Keep the reminder server's idea of "3pm" in step with wherever the user is.
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== state.settings.timeZone) saveSettings({ timeZone: tz });
  }, [state.settings.timeZone]);

  // Read ?ack= then clear the address bar.
  useEffect(() => {
    const ack = ackFromUrl(window.location.href);
    if (ack) acknowledge(ack);
    if (window.location.search) window.history.replaceState(null, "", "/");
  }, []);

  // A notification tapped while the app is already open.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== "open") return;
      const ack = ackFromUrl(e.data.url);
      if (ack) acknowledge(ack);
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

  // A deleted list, client or project can leave the saved place pointing at nothing.
  const gone = (p: Place) =>
    // "list:<id>" or "list:<id>/<section id>" (a section of a space).
    (p.startsWith("list:") && !state.lists.some((l) => l.id === parseSpacePlace(p).listId)) ||
    (p.startsWith("client:") && !(state.clients ?? []).some((c) => `client:${c.id}` === p)) ||
    // "project:<id>" or "project:<id>/<part id>" (a part picked in the sidebar).
    (p.startsWith("project:") && !(state.projects ?? []).some((x) => x.id === p.slice(8).split("/")[0]));
  const safePlace: Place = gone(place) ? (isCrm(place) ? "projects" : "home") : place;
  const safeCrm: CrmPlace = gone(lastCrm) ? "projects" : lastCrm;

  const pick = (p: Place) => {
    setPlaceState(p);
    if (isCrm(p)) setLastCrm(p);
    else if (isMsg(p)) {
      if (!p.startsWith("dm:")) setLastMsgList(p);
    } else if (p !== "home" && p !== "calendar" && p !== "routines" && p !== "matrix" && p !== "focus" && p !== "journal" && p !== "shared" && p !== "jobs" && !isTx(p) && !isBrain(p)) setLastView(p);
    // Lists, tags and Completed open from the Projects panel, so the briefcase goes back to them.
    if (p.startsWith("list:") || p.startsWith("tag:") || p === "closed") setLastCrm(p as CrmPlace);
    setDrawer(false);
  };
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });

  // A message notification tapped while the app is already open.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const dm = e.data?.type === "open" ? dmFromUrl(e.data.url) : null;
      if (dm) pickRef.current(`dm:${dm}`);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  const ui = useMemo<UI>(
    () => ({
      openNew: (draft) => setModal({ type: "task", draft }),
      openEdit: (id) => setModal({ type: "task", id }),
      openList: (id) => setModal({ type: "list", id }),
      openFolder: (id) => setModal({ type: "folder", id }),
      openQuickAdd: (defaults) => setModal({ type: "quick", defaults }),
      openSettings: () => setModal({ type: "settings" }),
      openRoutine: (id) => setModal({ type: "routine", id }),
      openEvent: (draft) => setModal({ type: "event", draft }),
      openClient: (id) => setModal({ type: "client", id }),
      openProject: (id, clientId) => setModal({ type: "project", id, clientId }),
      go: (p) => pickRef.current(p),
    }),
    [],
  );

  const close = () => setModal(null);
  // A check-in for a task that's since been answered elsewhere (e.g. on the other device) shows nothing.
  const staleCheckin = modal?.type === "checkin" && !state.tasks.some((t) => t.id === modal.id && t.status === "todo");
  const mode = modeOf(safePlace);
  const onCalendar = mode === "calendar";
  // On a project, the add button adds a to-do to it.
  const shownProject = safePlace.startsWith("project:") ? (state.projects ?? []).find((p) => p.id === safePlace.slice(8).split("/")[0]) : undefined;
  const addDefaults: Draft | undefined = shownProject ? { projectId: shownProject.id, listId: shownProject.listId } : undefined;
  // Travinyx has its own menu in place of the planner's while it's open.
  const nav = isTx(safePlace) ? <TravinyxNav current={safePlace} onPick={pick} /> : <CrmNav current={safePlace} onPick={pick} />;

  // The night's journal: asked once at the journal time (Settings), if today's entry isn't written yet.
  const { notes } = useNotes();
  const journalAt = state.settings.journalAt ?? "22:30";
  const [tonightAsked, setTonightAsked] = usePref<string>("tonightAsked", "");
  const tonightDue = !!journalAt && now >= toDate(day, journalAt).getTime() && tonightAsked !== day && !dayEntry(notes, day);
  const noteTask = noteTarget(state, now);
  const [noteSpace, setNoteSpace] = useState<string | null>(null);


  return (
    <UIContext.Provider value={ui}>
      <div className="flex h-dvh overflow-hidden bg-canvas">
        {/* The sidebar: everything, labelled. */}
        <aside className="hidden w-[240px] shrink-0 flex-col border-r border-line bg-rail md:flex">
          <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-4">
            <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-ink text-[13px] font-semibold text-canvas">P</span>
            <span className="text-[15px] font-semibold">Planner</span>
          </div>
          <div className="min-h-0 flex-1 pt-2">{nav}</div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top bar: search, write a note, add a task. */}
          <div className="hidden h-14 shrink-0 items-center gap-3 border-b border-line px-6 md:flex">
            <SearchBox />
            <span className="flex-1" />
            <button
              onClick={() => {
                // In a space (or a section of one), the note goes there. Otherwise the space of the block on now.
                setNoteSpace(safePlace.startsWith("list:") ? safePlace.slice(5) : noteTask?.listId ?? null);
                setModal({ type: "note" });
              }}
              className="flex h-9 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3.5 text-[13.5px] font-medium hover:bg-hover"
            >
              <Icon name="pen" size={15} /> Note
            </button>
            <button
              onClick={() => ui.openQuickAdd(addDefaults)}
              className="flex h-9 items-center gap-2 rounded-[10px] bg-accent px-3.5 text-[13.5px] font-semibold text-accent-ink hover:brightness-110"
            >
              <Icon name="plus" size={15} /> Add
            </button>
          </div>

        <div className="flex min-h-0 flex-1">
        {onCalendar && (
          <aside className="hidden w-[250px] shrink-0 flex-col border-r border-line bg-panel pt-3 lg:flex">
            <CalendarPanel selected={shownDay} onPick={(day) => setJump((j) => ({ day, n: (j?.n ?? 0) + 1 }))} />
          </aside>
        )}
        {mode === "messages" && (
          <aside className="hidden w-[256px] shrink-0 flex-col border-r border-line bg-panel pt-3 md:flex">
            <MessagesNav current={safePlace} onPick={pick} />
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          {safePlace === "home" ? (
            <HomeView />
          ) : safePlace === "overdue" ? (
            <OverdueView />
          ) : onCalendar ? (
            <CalendarView onMenu={() => setDrawer(true)} jump={jump} onShown={setShownDay} />
          ) : safePlace.startsWith("dm:") ? (
            <ThreadView key={safePlace} threadId={safePlace.slice(3)} onMenu={() => setDrawer(true)} onPick={pick} back={() => pick(lastMsgList)} />
          ) : isMsg(safePlace) ? (
            <MessagesView place={safePlace} onMenu={() => setDrawer(true)} onPick={pick} />
          ) : safePlace === "projects" ? (
            <ProjectsHome onMenu={() => setDrawer(true)} />
          ) : safePlace.startsWith("client:") ? (
            <ClientView key={safePlace} clientId={safePlace.slice(7)} onMenu={() => setDrawer(true)} />
          ) : safePlace.startsWith("project:") ? (
            <ProjectView key={safePlace} projectId={safePlace.slice(8).split("/")[0]} initialPart={safePlace.slice(8).split("/")[1] ?? null} onMenu={() => setDrawer(true)} />
          ) : safePlace === "routines" ? (
            <RoutinesView onMenu={() => setDrawer(true)} />
          ) : safePlace === "matrix" ? (
            <MatrixView />
          ) : safePlace === "focus" ? (
            <FocusView onMenu={() => setDrawer(true)} />
          ) : safePlace === "journal" ? (
            <JournalView onMenu={() => setDrawer(true)} />
          ) : safePlace === "shared" ? (
            <ClaudeCodexView onMenu={() => setDrawer(true)} />
          ) : safePlace === "jobs" ? (
            <JobsView onMenu={() => setDrawer(true)} />
          ) : isTx(safePlace) ? (
            <TravinyxView place={safePlace} onMenu={() => setDrawer(true)} />
          ) : isBrain(safePlace) ? (
            <BrainView key={safePlace} focus={safePlace === "brain" ? null : safePlace.slice(6)} />
          ) : safePlace.startsWith("list:") ? (
            <SpaceView key={safePlace} {...parseSpacePlace(safePlace)} onMenu={() => setDrawer(true)} onPick={pick} />
          ) : (
            <TaskList key={safePlace} view={safePlace as ViewId} onMenu={() => setDrawer(true)} onPick={pick} />
          )}
        </main>
        </div>
        </div>

        {/* Phone: tab bar and add button */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-line bg-canvas/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
          <TabButton active={mode === "home"} label="Home" icon="home" onClick={() => pick("home")} />
          <TabButton active={onCalendar} label="Calendar" icon="calendar" onClick={() => pick("calendar")} />
          <TabButton active={mode === "priorities"} label="Priorities" icon="grid" onClick={() => pick("matrix")} />
          <TabButton active={mode === "journal"} label="Journal" icon="book" onClick={() => pick("journal")} />
          <TabButton active={mode === "crm" || mode === "tasks"} label="More" icon="menu" onClick={() => setDrawer(true)} />
        </nav>
        {/* Not on Messages, where it would sit over the conversation. "Add follow-up" is there instead. */}
        {mode !== "messages" && mode !== "journal" && safePlace !== "shared" && safePlace !== "jobs" && !safePlace.startsWith("list:") && !isBrain(safePlace) && (
          <button
            onClick={() => ui.openQuickAdd(addDefaults)}
            className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-30 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-accent text-accent-ink shadow-[0_6px_20px_rgba(47,91,216,0.35)] transition-transform duration-300 active:scale-95 md:hidden"
            aria-label="Add task"
          >
            <Icon name="plus" size={24} />
          </button>
        )}

        {drawer && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="anim-fade absolute inset-0 bg-[rgba(20,17,12,0.32)]" onClick={() => setDrawer(false)} />
            <div className="anim-drawer-right absolute inset-y-0 right-0 flex w-[280px] max-w-[85vw] flex-col bg-panel pt-[env(safe-area-inset-top)] shadow-[var(--shadow-float)]">
              <div className="flex items-center gap-2.5 px-5 pb-4 pt-5">
                <span className="font-display text-[15px] font-semibold">Planner</span>
              </div>
              <div className="min-h-0 flex-1">{nav}</div>
            </div>
          </div>
        )}

        {safePlace !== "focus" && <FocusBar onOpen={() => pick("focus")} />}
        <MoveNotice />

        {modal?.type === "task" &&<TaskEditor key={modal.id ?? "new"} taskId={modal.id} draft={modal.draft} onClose={close} />}
        {modal?.type === "list" && <ListEditor listId={modal.id} onClose={close} />}
        {modal?.type === "folder" && <FolderEditor folderId={modal.id} onClose={close} />}
        {modal?.type === "settings" && <SettingsEditor onClose={close} />}
        {modal?.type === "routine" && <RoutineEditor key={modal.id ?? "new"} routineId={modal.id} onClose={close} />}
        {modal?.type === "event" && <TaskEditor key="event" draft={{ ...modal.draft, kind: "fixed" }} onClose={close} />}
        {modal?.type === "client" && (
          <ClientEditor key={modal.id ?? "new"} clientId={modal.id} onClose={close} onSaved={(c) => !modal.id && pick(`client:${c.id}`)} />
        )}
        {modal?.type === "project" && (
          <ProjectEditor
            key={modal.id ?? "new"}
            projectId={modal.id}
            clientId={modal.clientId}
            onClose={close}
            onSaved={(p) => !modal.id && pick(`project:${p.id}`)}
          />
        )}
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
        {!modal && !pendingCheckin && !drawer && tonightDue && <TonightSheet onClose={() => setTonightAsked(day)} />}
        {modal?.type === "note" && (
          <Sheet title="Write a note" onClose={close} width="md:max-w-[600px]">
            <NoteComposer
              key={noteSpace ?? "none"}
              autoFocus
              stamp="full"
              defaults={{ space_id: noteSpace?.split("/")[0] ?? null, section_id: noteSpace?.split("/")[1] ?? null }}
              linkTask={noteTask}
              onPosted={close}
              above={
                <label className="mb-3 flex items-center gap-2 text-[13px] text-muted">
                  Space
                  <select
                    value={noteSpace ?? ""}
                    onChange={(e) => setNoteSpace(e.target.value || null)}
                    className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2 py-1 text-[13px] text-ink"
                  >
                    <option value="">None (journal only)</option>
                    {[...state.lists].sort((a, b) => a.order - b.order).flatMap((l) => [
                      <option key={l.id} value={l.id}>{l.name}</option>,
                      ...flatSections(l.sections ?? []).map(({ section, depth }) => (
                        <option key={section.id} value={`${l.id}/${section.id}`}>
                          {"   ".repeat(depth + 1)}
                          {section.name}
                        </option>
                      )),
                    ])}
                  </select>
                </label>
              }
            />
          </Sheet>
        )}
        {modal?.type === "quick" && (
          <Sheet title="Add" onClose={close}>
            <Segmented
              className="mb-4 w-full"
              value="task"
              onChange={(v) => (v === "event" ? ui.openEvent() : v === "routine" ? ui.openRoutine() : null)}
              options={[
                { value: "task", label: "Task" },
                { value: "event", label: "Event" },
                { value: "routine", label: "Routine" },
              ]}
            />
            <QuickAdd autoFocus defaults={modal.defaults} onAdded={close} />
            <p className="mt-3 text-[12px] leading-relaxed text-muted">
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

function TabButton({
  active,
  label,
  icon,
  onClick,
  badge = 0,
}: {
  active: boolean;
  label: string;
  icon: "calendar" | "home" | "grid" | "chat" | "briefcase" | "settings" | "book" | "menu";
  onClick: () => void;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-1 flex-col items-center gap-[3px] pb-1.5 pt-2 text-[10.5px] font-medium transition-colors ${active ? "text-ink" : "text-muted"}`}
    >
      <span className="relative">
        <Icon name={icon} size={21} className={active ? "text-accent" : ""} />
        <Badge n={badge} className="-right-2.5 -top-1" />
      </span>
      {label}
    </button>
  );
}
