"use client";

import { useMemo, useState } from "react";
import { deleteClient, saveClient, useAppState } from "@/lib/store";
import { todayYmd } from "@/lib/dates";
import { STAGE_NAMES, projectTasks, sortProjects } from "@/lib/projects";
import { countFor } from "@/lib/views";
import type { Client, ClientStage } from "@/lib/types";
import { Field, Segmented, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { ProjectCard } from "./Projects";
import { SyncLine, type Place } from "./Sidebar";
import { usePref, useUI } from "./ui";

/**
 * The Projects panel: clients (each folds open to its projects), personal projects, then lists.
 * Each list folds open to the tags used in it, which is where agents and notes will hook in later.
 */
export function CrmNav({ current, onPick }: { current: Place; onPick: (p: Place) => void }) {
  const state = useAppState();
  const ui = useUI();
  const today = todayYmd();
  const clients = [...(state.clients ?? [])].sort((a, b) => stageRank[a.stage] - stageRank[b.stage] || label(a).localeCompare(label(b)));
  const projects = sortProjects(state.projects ?? []).filter((p) => p.status !== "done");
  const personal = projects.filter((p) => !p.clientId || !clients.some((c) => c.id === p.clientId));
  const lists = [...state.lists].sort((a, b) => a.order - b.order);
  // Folded-shut clients, and opened lists, are remembered on this device.
  const [shut, setShut] = usePref<string[]>("crmShut", []);
  const [opened, setOpened] = usePref<string[]>("listsOpen", []);
  const toggle = (ids: string[], set: (v: string[]) => void, id: string) => set(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  const tagsIn = useMemo(() => {
    const out = new Map<string, Map<string, number>>();
    for (const t of state.tasks) {
      if (t.status !== "todo" || !t.listId || !t.tags.length) continue;
      const m = out.get(t.listId) ?? new Map<string, number>();
      for (const tag of t.tags) m.set(tag, (m.get(tag) ?? 0) + 1);
      out.set(t.listId, m);
    }
    return out;
  }, [state.tasks]);

  const row = (place: Place, text: React.ReactNode, lead: React.ReactNode, right?: React.ReactNode) => (
    <button
      key={place}
      onClick={() => onPick(place)}
      className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-[7px] text-left text-[13.5px] transition-colors duration-150 ${
        current === place ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink"
      }`}
    >
      <span className={`flex w-[18px] shrink-0 justify-center ${current === place ? "text-accent" : "text-muted"}`}>{lead}</span>
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {right}
    </button>
  );

  const count = (n: number) => (n ? <span className="text-[12px] tabular-nums text-muted">{n}</span> : undefined);
  const openCount = (projectId: string) => projectTasks(state, projectId).filter((t) => t.status === "todo").length;
  const listDot = (color: string) => <span className="h-[9px] w-[9px] rounded-full" style={{ background: color }} />;
  const projectDot = (listId: string | null) => listDot(state.lists.find((l) => l.id === listId)?.color ?? "var(--line-strong)");

  const fold = (isOpen: boolean, onClick: () => void, name: string) => (
    <button
      onClick={onClick}
      className="flex h-[30px] w-[22px] shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-hover hover:text-ink"
      aria-expanded={isOpen}
      aria-label={`${isOpen ? "Fold" : "Open"} ${name}`}
    >
      <Icon name={isOpen ? "down" : "right"} size={13} />
    </button>
  );

  const heading = (text: string, add?: () => void, addLabel?: string) => (
    <div className="mb-1 mt-6 flex items-center justify-between pl-2.5 pr-1">
      <span className="text-[12px] font-medium text-muted">{text}</span>
      {add && (
        <button onClick={add} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label={addLabel} title={addLabel}>
          <Icon name="plus" size={14} />
        </button>
      )}
    </div>
  );

  return (
    <nav className="thin-scroll flex h-full flex-col overflow-y-auto px-3 pb-3">
      <div className="flex">{row("projects", "All projects", <Icon name="briefcase" size={16} />)}</div>

      {heading("Clients", () => ui.openClient(), "New client")}
      <div className="space-y-px">
        {clients.length === 0 && <p className="px-2.5 py-1 text-[12.5px] text-muted">No clients yet.</p>}
        {clients.map((c) => {
          const theirs = projects.filter((p) => p.clientId === c.id);
          const isOpen = !shut.includes(c.id);
          return (
            <div key={c.id}>
              <div className="flex items-center">
                {theirs.length > 0 ? fold(isOpen, () => toggle(shut, setShut, c.id), label(c)) : <span className="w-[22px] shrink-0" />}
                {row(
                  `client:${c.id}`,
                  label(c),
                  <Icon name="user" size={15} />,
                  c.stage === "client" ? count(theirs.reduce((n, p) => n + openCount(p.id), 0)) : <span className="text-[11.5px] text-muted">{STAGE_NAMES[c.stage]}</span>,
                )}
              </div>
              {isOpen && theirs.length > 0 && (
                <div className="ml-[38px] space-y-px border-l border-line pl-1.5">
                  {theirs.map((p) => (
                    <div key={p.id} className="flex">{row(`project:${p.id}`, p.name, projectDot(p.listId), count(openCount(p.id)))}</div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {heading("Personal projects", () => ui.openProject(), "New personal project")}
      <div className="space-y-px">
        {personal.length === 0 && <p className="px-2.5 py-1 text-[12.5px] text-muted">None yet.</p>}
        {personal.map((p) => (
          <div key={p.id} className="flex pl-[22px]">{row(`project:${p.id}`, p.name, projectDot(p.listId), count(openCount(p.id)))}</div>
        ))}
      </div>

      {heading("Lists", () => ui.openList(), "New list")}
      <div className="space-y-px">
        {lists.map((l) => {
          const tags = [...(tagsIn.get(l.id) ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
          const isOpen = opened.includes(l.id);
          return (
            <div key={l.id}>
              <div className="flex items-center">
                {tags.length > 0 ? fold(isOpen, () => toggle(opened, setOpened, l.id), l.name) : <span className="w-[22px] shrink-0" />}
                {row(`list:${l.id}`, l.name, listDot(l.color), count(countFor(`list:${l.id}`, state, today)))}
              </div>
              {isOpen && tags.length > 0 && (
                <div className="ml-[38px] space-y-px border-l border-line pl-1.5">
                  {tags.map(([tag, n]) => (
                    <div key={tag} className="flex">{row(`tag:${tag}`, tag, <span className="text-[13px] font-medium">#</span>, count(n))}</div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex-1" />
      <div className="mt-6 flex">{row("closed", "Completed", <Icon name="done" size={16} />)}</div>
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

      <div className="thin-scroll flex-1 overflow-y-auto px-4 pb-32 md:px-10 md:pb-10">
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
