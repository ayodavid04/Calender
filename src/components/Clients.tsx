"use client";

import { useMemo, useState } from "react";
import { deleteClient, saveClient, useAppState } from "@/lib/store";
import { todayYmd } from "@/lib/dates";
import { priorityBoxes } from "@/lib/home";
import { STAGE_NAMES, projectColor, projectTasks, sortProjects } from "@/lib/projects";
import { childrenOf, spacePlace } from "@/lib/spaces";
import { countFor } from "@/lib/views";
import type { Client, ClientStage, Project } from "@/lib/types";
import { Field, Segmented, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { ProjectCard } from "./Projects";
import { isBrain, SyncLine, type Place } from "./Sidebar";
import { useReadyCount } from "./Travinyx";
import { usePref, useUI } from "./ui";

/**
 * The one sidebar: Home, Calendar, Priorities, Journal and Claude + Codex, then Clients (each folds open to its projects),
 * Personal projects (projects fold open to their parts), then Spaces (what lists became, folding open to their
 * sections). Desktop sidebar and the phone menu.
 */
export function CrmNav({ current, onPick }: { current: Place; onPick: (p: Place) => void }) {
  const state = useAppState();
  const ui = useUI();
  const today = todayYmd();
  const clients = [...(state.clients ?? [])].sort((a, b) => stageRank[a.stage] - stageRank[b.stage] || label(a).localeCompare(label(b)));
  const projects = sortProjects(state.projects ?? []).filter((p) => p.status !== "done");
  const personal = projects.filter((p) => !p.clientId || !clients.some((c) => c.id === p.clientId));
  const lists = [...state.lists].sort((a, b) => a.order - b.order);
  const doNow = useMemo(() => priorityBoxes(state, today).do.length, [state, today]);
  const readyToCall = useReadyCount();
  // Folded-shut clients, and projects opened to show their parts, are remembered on this device.
  const [shut, setShut] = usePref<string[]>("crmShut", []);
  const [partsOpen, setPartsOpen] = usePref<string[]>("partsOpen", []);
  // Spaces start folded so the sidebar has room for what comes next: the Spaces heading opens the group,
  // each space drops down to its sections, each section to its own. What's opened is remembered on this device.
  const [spacesGroupOpen, setSpacesGroupOpen] = usePref<boolean>("spacesGroupOpen", true);
  const [spacesOpen, setSpacesOpen] = usePref<string[]>("spacesOpen", []);
  const [sectionsOpen, setSectionsOpen] = usePref<string[]>("sectionsOpen", []);
  const toggle = (ids: string[], set: (v: string[]) => void, id: string) => set(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  // The Brain row stays lit when the Brain was opened at one dot ("brain:<id>").
  const isOn = (place: Place) => current === place || (place === "brain" && isBrain(current));
  const row = (place: Place, text: React.ReactNode, lead: React.ReactNode, right?: React.ReactNode) => (
    <button
      key={place}
      onClick={() => onPick(place)}
      aria-current={isOn(place) ? "page" : undefined}
      className={`flex h-[32px] min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-left text-[13.5px] transition-colors duration-150 ${
        isOn(place) ? "bg-accent-soft font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink"
      }`}
    >
      {lead !== null && <span className={`flex w-[18px] shrink-0 justify-center ${isOn(place) ? "text-accent" : "text-muted"}`}>{lead}</span>}
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {right}
    </button>
  );

  const count = (n: number) => (n ? <span className="text-[12px] tabular-nums text-muted">{n}</span> : undefined);
  const openCount = (projectId: string) => projectTasks(state, projectId).filter((t) => t.status === "todo").length;
  const listDot = (color: string) => <span className="h-[9px] w-[9px] rounded-full" style={{ background: color }} />;
  // Projects get a square in their own colour, spaces a round dot, so the two never look alike.
  const projectDot = (p: Project) => <span className="h-[9px] w-[9px] rounded-[3px]" style={{ background: projectColor(p, state.projects ?? []) }} />;

  const fold = (isOpen: boolean, onClick: () => void, name: string) => (
    <button
      onClick={onClick}
      className="flex h-[30px] w-[20px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-hover hover:text-ink"
      aria-expanded={isOpen}
      aria-label={`${isOpen ? "Fold" : "Open"} ${name}`}
    >
      <Icon name={isOpen ? "down" : "right"} size={12} />
    </button>
  );

  /** A project, with a dropdown of its parts (warehouse, SQL, report...) when it has any. Each part opens its own board. */
  const projectRow = (p: Project) => {
    const isOpen = partsOpen.includes(p.id);
    const open = projectTasks(state, p.id).filter((t) => t.status === "todo");
    return (
      <div key={p.id}>
        <div className="flex items-center">
          {p.features.length > 0 ? fold(isOpen, () => toggle(partsOpen, setPartsOpen, p.id), p.name) : <span className="w-[20px] shrink-0" />}
          {row(`project:${p.id}`, p.name, projectDot(p), count(open.length))}
        </div>
        {isOpen && p.features.length > 0 && (
          <div className="ml-[30px] space-y-px border-l border-line pl-1.5">
            {p.features.map((f) => {
              const all = projectTasks(state, p.id).filter((t) => t.featureId === f.id);
              const done = all.filter((t) => t.status === "done").length;
              return (
                <div key={f.id} className="flex">
                  {row(
                    `project:${p.id}/${f.id}`,
                    <span className="text-[13px]">{f.title}</span>,
                    <span className="h-[5px] w-[5px] rounded-full bg-line-strong" />,
                    all.length > 0 ? (
                      <span className="block h-[4px] w-[24px] shrink-0 overflow-hidden rounded-full bg-sunken" title={`${done} of ${all.length} done`}>
                        <span className="block h-full bg-[#23824f]" style={{ width: `${(done / all.length) * 100}%` }} />
                      </span>
                    ) : undefined,
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const heading = (text: React.ReactNode, actions?: React.ReactNode) => (
    <div className="mb-1 mt-5 flex items-center justify-between pl-2.5 pr-1">
      <span className="text-[12px] font-medium text-muted">{text}</span>
      <span className="flex">{actions}</span>
    </div>
  );
  const addButton = (onClick: () => void, title: string, icon: "plus" | "user" = "plus") => (
    <button onClick={onClick} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label={title} title={title}>
      <Icon name={icon} size={14} />
    </button>
  );

  return (
    <nav className="thin-scroll flex h-full flex-col overflow-y-auto px-2.5 pb-3">
      <div className="space-y-px pt-1">
        <div className="flex">{row("home", "Home", <Icon name="home" size={16} />)}</div>
        <div className="flex">{row("calendar", "Calendar", <Icon name="calendar" size={16} />)}</div>
        <div className="flex">{row("matrix", "Priorities", <Icon name="grid" size={16} />, count(doNow))}</div>
        <div className="flex">{row("journal", "Journal", <Icon name="book" size={16} />)}</div>
        <div className="flex">{row("shared", "Claude + Codex", <Icon name="talk" size={16} />)}</div>
      </div>

      {/* Travinyx opens with its own menu, and shows the firms ready to call. */}
      {heading("Dashboards")}
      <div className="space-y-px">
        <div className="flex">
          {row("tx:overview", "Travinyx", <Icon name="briefcase" size={16} />, readyToCall ? <span className="tx-count" title={`${readyToCall} ready to call`}>{readyToCall}</span> : undefined)}
        </div>
        <div className="flex">{row("jobs", "Jobs", <Icon name="note" size={16} />)}</div>
        <div className="flex" title="Trading gets its own dashboard later">
          <div className="flex h-[32px] min-w-0 flex-1 cursor-default items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-[13.5px] text-muted" aria-disabled="true">
            <span className="flex w-[18px] shrink-0 justify-center">
              <Icon name="trend" size={16} />
            </span>
            <span className="min-w-0 flex-1 truncate">Trading</span>
            <span className="tx-later">Later</span>
          </div>
        </div>
      </div>

      {heading(
        <button onClick={() => onPick("projects")} className="hover:text-ink">
          Clients
        </button>,
        addButton(() => ui.openClient(), "New client", "user"),
      )}
      <div className="space-y-px">
        {clients.length === 0 && <p className="px-2.5 py-1 text-[12.5px] text-muted">No clients yet.</p>}
        {clients.map((c) => {
          const theirs = projects.filter((p) => p.clientId === c.id);
          const isOpen = !shut.includes(c.id);
          return (
            <div key={c.id}>
              <div className="flex items-center">
                {theirs.length > 0 ? fold(isOpen, () => toggle(shut, setShut, c.id), label(c)) : <span className="w-[20px] shrink-0" />}
                {row(
                  `client:${c.id}`,
                  label(c),
                  <Icon name="user" size={15} />,
                  c.stage === "client" ? count(theirs.reduce((n, p) => n + openCount(p.id), 0)) : <span className="text-[11.5px] text-muted">{STAGE_NAMES[c.stage]}</span>,
                )}
              </div>
              {isOpen && theirs.length > 0 && <div className="ml-[14px] space-y-px">{theirs.map(projectRow)}</div>}
            </div>
          );
        })}
      </div>

      {heading(
        <button onClick={() => onPick("projects")} className="hover:text-ink">
          Personal projects
        </button>,
        addButton(() => ui.openProject(), "New personal project"),
      )}
      <div className="space-y-px">
        {personal.length === 0 && <p className="px-2.5 py-1 text-[12.5px] text-muted">None yet.</p>}
        {personal.map(projectRow)}
      </div>

      {heading(
        <button onClick={() => setSpacesGroupOpen(!spacesGroupOpen)} aria-expanded={spacesGroupOpen} className="-ml-1 flex items-center gap-1 hover:text-ink">
          <Icon name={spacesGroupOpen ? "down" : "right"} size={11} />
          Spaces
          {!spacesGroupOpen && <span className="tabular-nums">· {lists.length}</span>}
        </button>,
        addButton(() => ui.openList(), "New space"),
      )}
      {spacesGroupOpen && <div className="space-y-px">
        {/* The Brain first: every space, project, task and note as one picture, with Claude's memory. */}
        <div className="flex items-center">
          <span className="w-[20px] shrink-0" />
          {row("brain", "Brain", <Icon name="brain" size={16} />)}
        </div>
        {/* Each list is a space now: its notes feed, with its to-dos one tab across. Tags stay out of sight.
            A space with sections (Travinyx > Leads, Trading > Gold > Claude's calls) folds open to them. */}
        {lists.map((l) => {
          const top = childrenOf(l, null);
          const isOpen = spacesOpen.includes(l.id);
          return (
            <div key={l.id}>
              <div className="flex items-center">
                {top.length > 0 ? fold(isOpen, () => toggle(spacesOpen, setSpacesOpen, l.id), l.name) : <span className="w-[20px] shrink-0" />}
                {row(spacePlace(l.id), l.name, listDot(l.color), count(countFor(`list:${l.id}`, state, today)))}
              </div>
              {isOpen && top.length > 0 && (
                <div className="ml-[30px] space-y-px border-l border-line pl-0.5">
                  {top.map((sec) => {
                    const inner = childrenOf(l, sec.id);
                    const secOpen = sectionsOpen.includes(sec.id);
                    return (
                      <div key={sec.id}>
                        <div className="flex items-center">
                          {inner.length > 0 ? fold(secOpen, () => toggle(sectionsOpen, setSectionsOpen, sec.id), sec.name) : <span className="w-[20px] shrink-0" />}
                          {row(spacePlace(l.id, sec.id), <span className="text-[13px]">{sec.name}</span>, <span className="h-[5px] w-[5px] rounded-full bg-line-strong" />)}
                        </div>
                        {secOpen && inner.length > 0 && (
                          <div className="ml-[29px] space-y-px border-l border-line pl-0.5">
                            {inner.map((c) => (
                              <div key={c.id} className="flex">
                                {row(spacePlace(l.id, c.id), <span className="text-[12.5px]">{c.name}</span>, null)}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>}

      <div className="flex-1" />
      <div className="mt-5 space-y-px">
        <div className="flex">{row("closed", "Completed", <Icon name="done" size={16} />)}</div>
        <div className="flex">
          <button onClick={() => ui.openSettings()} className="flex h-[32px] flex-1 items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-left text-[13.5px] text-ink-2 hover:bg-hover hover:text-ink">
            <span className="flex w-[18px] justify-center text-muted">
              <Icon name="settings" size={16} />
            </span>
            Settings
          </button>
        </div>
      </div>
      <SyncLine />
    </nav>
  );
}

const stageRank: Record<ClientStage, number> = { client: 0, lead: 1, past: 2 };
const label = (c: Client) => c.business || c.name || "Unnamed";

/** Turns "kashmotors.ie" into a link that opens. */
const webUrl = (s: string) => (/^https?:\/\//i.test(s) ? s : `https://${s}`);

export function ClientView({ clientId, onMenu }: { clientId: string; onMenu: () => void }) {
  const state = useAppState();
  const ui = useUI();
  const client = (state.clients ?? []).find((c) => c.id === clientId);
  if (!client) return null;
  const projects = sortProjects((state.projects ?? []).filter((p) => p.clientId === client.id));

  const contact: { icon: string; text: string; href: string }[] = [
    ...(client.phone ? [{ icon: "phone", text: client.phone, href: `tel:${client.phone.replace(/\s+/g, "")}` }] : []),
    ...(client.email ? [{ icon: "mail", text: client.email, href: `mailto:${client.email}` }] : []),
    ...(client.website ? [{ icon: "globe", text: client.website.replace(/^https?:\/\//i, "").replace(/\/$/, ""), href: webUrl(client.website) }] : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-[1040px] items-start gap-2.5 px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))] md:px-10 md:pb-4 md:pt-7">
        <div className="min-w-0 flex-1">
          <h1 className="font-display truncate text-[22px] font-semibold leading-none md:text-[26px]">{label(client)}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
            {client.business && client.name && <span className="text-ink-2">{client.name}</span>}
            <span>{STAGE_NAMES[client.stage]}</span>
          </p>
        </div>
        <button onClick={() => ui.openClient(client.id)} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Edit client">
          <Icon name="edit" size={16} />
        </button>
        <button onClick={onMenu} className="-mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink md:hidden" aria-label="Clients">
          <Icon name="menu" />
        </button>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-[calc(10rem+env(safe-area-inset-bottom))] md:px-10 md:pb-10">
        <div className="mx-auto max-w-[1040px]">
          {contact.length > 0 && (
            <div className="mb-5 flex flex-wrap gap-2">
              {contact.map((c) => (
                <a
                  key={c.href}
                  href={c.href}
                  target={c.icon === "globe" ? "_blank" : undefined}
                  rel="noopener noreferrer"
                  className="flex min-w-0 items-center gap-2 rounded-[var(--radius-md)] bg-sunken px-3 py-2 text-[13px] font-medium text-ink-2 transition-colors hover:text-ink"
                >
                  <Icon name={c.icon} size={14} className="shrink-0 text-muted" />
                  <span className="truncate">{c.text}</span>
                </a>
              ))}
            </div>
          )}
          {client.notes && <p className="mb-7 max-w-[720px] whitespace-pre-line text-[14px] leading-relaxed text-ink-2">{client.notes}</p>}

          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-[13px] font-semibold text-ink">Projects</h2>
            <span className="text-[12px] tabular-nums text-muted">{projects.length || ""}</span>
          </div>
          {projects.length === 0 && <p className="mb-3 text-[13px] text-muted">Nothing on for {label(client)} yet.</p>}
          <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {projects.map((p) => <ProjectCard key={p.id} project={p} showClient={false} />)}
          </div>
          <button onClick={() => ui.openProject(undefined, client.id)} className={`${ghostButton} -ml-2`}>
            <Icon name="plus" size={15} /> New project for {label(client)}
          </button>
        </div>
      </div>
    </div>
  );
}

type ClientForm = Omit<Client, "id" | "createdAt" | "updatedAt">;

const STAGES: ClientStage[] = ["lead", "client", "past"];

export function ClientEditor({
  clientId,
  draft,
  onClose,
  onSaved,
  onDeleted,
}: {
  clientId?: string;
  /** Starting values for a new client, e.g. from someone who messaged. */
  draft?: Partial<ClientForm>;
  onClose: () => void;
  onSaved?: (c: Client) => void;
  onDeleted?: () => void;
}) {
  const state = useAppState();
  const existing = clientId ? (state.clients ?? []).find((c) => c.id === clientId) : undefined;
  const [form, setForm] = useState<ClientForm>(() =>
    existing
      ? { name: existing.name, business: existing.business, email: existing.email, phone: existing.phone, website: existing.website, notes: existing.notes, stage: existing.stage }
      : { name: "", business: "", email: "", phone: "", website: "", notes: "", stage: "client", ...draft },
  );
  const set = (patch: Partial<ClientForm>) => setForm((f) => ({ ...f, ...patch }));
  if (clientId && !existing) return null;

  const canSave = !!(form.business.trim() || form.name.trim());
  const save = () => {
    if (!canSave) return;
    const trimmed = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === "string" && k !== "notes" ? v.trim() : v])) as ClientForm;
    const saved = saveClient({ ...trimmed, id: existing?.id });
    onSaved?.(saved);
    onClose();
  };

  const theirProjects = existing ? (state.projects ?? []).filter((p) => p.clientId === existing.id).length : 0;

  const footer = (
    <>
      {existing && (
        <button
          className={`${ghostButton} px-2.5 hover:text-danger`}
          onClick={() => {
            const note = theirProjects ? ` Their ${theirProjects} project${theirProjects === 1 ? "" : "s"} stay, without a client.` : "";
            if (confirm(`Delete ${label(existing)}?${note}`)) {
              deleteClient(existing.id);
              onDeleted?.();
              onClose();
            }
          }}
          aria-label="Delete client"
          title="Delete client"
        >
          <Icon name="trash" size={16} />
        </button>
      )}
      <div className="flex-1" />
      <button className={ghostButton} onClick={onClose}>Cancel</button>
      <button className={primaryButton} onClick={save} disabled={!canSave}>{existing ? "Save" : "Add client"}</button>
    </>
  );

  return (
    <Sheet title={existing ? "Client" : "New client"} onClose={onClose} footer={footer}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input
          className="font-display mb-1 w-full bg-transparent text-[20px] font-semibold text-ink outline-none placeholder:text-muted"
          placeholder="Business, e.g. Kash Motors"
          value={form.business}
          autoFocus={!existing}
          onChange={(e) => set({ business: e.target.value })}
        />
        <input
          className="mb-5 w-full bg-transparent text-[14px] text-ink-2 outline-none placeholder:text-muted"
          placeholder="Who you deal with, e.g. Nestor"
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <Field label="Stage">
          <Segmented className="w-full" value={form.stage} onChange={(stage) => set({ stage })} options={STAGES.map((s) => ({ value: s, label: STAGE_NAMES[s] }))} />
        </Field>
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Phone">
            <input className={inputClass} type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <input className={inputClass} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
        </div>
        <Field label="Website">
          <input className={inputClass} placeholder="kashmotors.ie" value={form.website} onChange={(e) => set({ website: e.target.value })} />
        </Field>
        <Field label="Notes">
          <textarea className={`${inputClass} min-h-[90px] resize-y`} placeholder="Where they are, what they do, how they like to be contacted" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
