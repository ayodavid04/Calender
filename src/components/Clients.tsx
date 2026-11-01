"use client";

import { useState } from "react";
import { deleteClient, saveClient, useAppState } from "@/lib/store";
import { STAGE_NAMES, progress, projectTasks, sortProjects } from "@/lib/projects";
import type { Client, ClientStage } from "@/lib/types";
import { Field, Segmented, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { ProjectCard } from "./Projects";
import type { Place } from "./Sidebar";
import { useUI } from "./ui";

/** The side panel on the Clients screen: every client, with their projects underneath like lists in a folder. */
export function CrmNav({ current, onPick }: { current: Place; onPick: (p: Place) => void }) {
  const state = useAppState();
  const ui = useUI();
  const clients = [...(state.clients ?? [])].sort((a, b) => stageRank[a.stage] - stageRank[b.stage] || label(a).localeCompare(label(b)));
  const projects = sortProjects(state.projects ?? []).filter((p) => p.status !== "done");
  const loose = projects.filter((p) => !p.clientId || !clients.some((c) => c.id === p.clientId));
  const active = (state.projects ?? []).filter((p) => p.status === "active").length;

  const row = (place: Place, text: React.ReactNode, lead: React.ReactNode, right?: React.ReactNode) => (
    <button
      key={place}
      onClick={() => onPick(place)}
      className={`flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-[7px] text-left text-[13.5px] transition-colors duration-150 ${
        current === place ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink"
      }`}
    >
      <span className={`flex w-[18px] justify-center ${current === place ? "text-accent" : "text-muted"}`}>{lead}</span>
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {right}
    </button>
  );

  const projectRow = (id: string, name: string) => {
    const p = progress(projectTasks(state, id));
    return row(`project:${id}`, name, <Icon name="board" size={14} />, p.total ? <span className="text-[12px] tabular-nums text-muted">{p.pct}%</span> : undefined);
  };

  return (
    <nav className="thin-scroll flex h-full flex-col overflow-y-auto px-3 pb-3">
      <div className="space-y-px">{row("projects", "All projects", <Icon name="briefcase" size={16} />, active ? <span className="text-[12px] tabular-nums text-muted">{active}</span> : undefined)}</div>

      <div className="mb-1 mt-6 flex items-center justify-between pl-2.5 pr-1">
        <span className="text-[12px] font-medium text-muted">Clients</span>
        <span className="flex">
          <button onClick={() => ui.openProject()} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="New project" title="New project">
            <Icon name="board" size={14} />
          </button>
          <button onClick={() => ui.openClient()} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="New client" title="New client">
            <Icon name="plus" size={14} />
          </button>
        </span>
      </div>

      <div className="space-y-px">
        {clients.length === 0 && <p className="px-2.5 py-1 text-[12.5px] text-muted">No clients yet.</p>}
        {clients.map((c) => {
          const theirs = projects.filter((p) => p.clientId === c.id);
          return (
            <div key={c.id}>
              {row(`client:${c.id}`, label(c), <Icon name="user" size={15} />, c.stage === "client" ? undefined : <span className="text-[11.5px] text-muted">{STAGE_NAMES[c.stage]}</span>)}
              {theirs.length > 0 && <div className="ml-[17px] space-y-px border-l border-line pl-1.5">{theirs.map((p) => projectRow(p.id, p.name))}</div>}
            </div>
          );
        })}
        {loose.length > 0 && (
          <>
            <div className="mb-1 mt-4 pl-2.5 text-[12px] font-medium text-muted">No client</div>
            {loose.map((p) => projectRow(p.id, p.name))}
          </>
        )}
      </div>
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
