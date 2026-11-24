"use client";

import { useState } from "react";
import { deleteFolder, deleteList, saveFolder, saveList, useAppState } from "@/lib/store";
import { fmtTime } from "@/lib/dates";
import { flatSections, removeSection } from "@/lib/spaces";
import type { Hours, Section } from "@/lib/types";
import { Field, Sheet, ghostButton, inputClass, primaryButton } from "./Sheet";
import { Icon } from "./Icon";
import { LIST_COLORS } from "./ui";

export function ListEditor({ listId, onClose }: { listId?: string; onClose: () => void }) {
  const state = useAppState();
  const existing = listId ? state.lists.find((l) => l.id === listId) : undefined;
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState(existing?.color ?? LIST_COLORS[0]);
  const [folderId, setFolderId] = useState<string | null>(existing?.folderId ?? null);
  const [hours, setHours] = useState<Hours | null>(existing?.hours ?? null);
  const [sections, setSections] = useState<Section[]>(existing?.sections ?? []);
  const { dayStart, dayEnd } = state.settings;

  const save = () => {
    if (!name.trim()) return;
    if (hours && (hours.end <= hours.start || !hours.days.length)) return;
    const named = sections.map((x) => ({ ...x, name: x.name.trim() })).filter((x) => x.name);
    saveList({ id: existing?.id, name: name.trim(), color, folderId, hours, sections: named.length ? named : undefined });
    onClose();
  };

  return (
    <Sheet
      title={existing ? "Edit space" : "New space"}
      onClose={onClose}
      footer={
        <>
          {existing && (
            <button
              className={`${ghostButton} text-danger`}
              onClick={() => {
                if (confirm(`Delete the space "${existing.name}"? Its to-dos move to Inbox. Its notes stay, in the journal and search.`)) {
                  deleteList(existing.id);
                  onClose();
                }
              }}
            >
              <Icon name="trash" />
            </button>
          )}
          <div className="flex-1" />
          <button className={ghostButton} onClick={onClose}>Cancel</button>
          <button className={primaryButton} onClick={save}>Save</button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Name">
          <input className={inputClass} value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder="e.g. Travinyx" />
        </Field>
        <Field label="Colour">
          <div className="flex flex-wrap gap-2">
            {LIST_COLORS.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                className="h-8 w-8 rounded-full ring-offset-2 ring-offset-surface"
                style={{ background: c, boxShadow: color === c ? `0 0 0 2px var(--surface), 0 0 0 4px ${c}` : undefined }}
                aria-label={`Colour ${c}`}
              />
            ))}
          </div>
        </Field>
        <Field label="Sections" hint="Channels inside the space, e.g. Leads, Content, Websites. A section can have sections of its own, like Gold > My calls.">
          <SectionsEditor sections={sections} onChange={setSections} />
        </Field>
        <Field label="Folder">
          <select className={inputClass} value={folderId ?? ""} onChange={(e) => setFolderId(e.target.value || null)}>
            <option value="">No folder</option>
            {state.folders.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </Field>
        <Field label="When tasks can be moved to">
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-[var(--radius-md)] bg-sunken p-[3px] text-[13px]">
            <button
              type="button"
              onClick={() => setHours(null)}
              className={`rounded-[6px] py-[5px] font-medium transition-all ${!hours ? "bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"}`}
            >
              Normal ({fmtTime(dayStart)} to {fmtTime(dayEnd)})
            </button>
            <button
              type="button"
              onClick={() => setHours(hours ?? { start: dayStart, end: dayEnd, days: [1, 2, 3, 4, 5] })}
              className={`rounded-[6px] py-[5px] font-medium transition-all ${hours ? "bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"}`}
            >
              Custom
            </button>
          </div>
          {hours && <HoursPicker hours={hours} onChange={setHours} />}
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function SectionsEditor({ sections, onChange }: { sections: Section[]; onChange: (s: Section[]) => void }) {
  const [text, setText] = useState("");
  const add = (parentId: string | null, name: string) => {
    if (!name.trim()) return;
    const made: Section = { id: newId(), name: name.trim(), ...(parentId ? { parentId } : {}) };
    // A new section inside another goes after that section's last one, so the order reads right.
    const at = parentId ? Math.max(...sections.map((x, i) => (x.id === parentId || x.parentId === parentId ? i : -1))) + 1 : sections.length;
    onChange([...sections.slice(0, at), made, ...sections.slice(at)]);
  };
  return (
    <div>
      <ul>
        {flatSections(sections).map(({ section: x, depth }) => (
          <li key={x.id} className="group flex items-center gap-1.5 py-0.5" style={{ paddingLeft: depth * 20 }}>
            <span className={`shrink-0 rounded-full ${depth ? "h-[4px] w-[4px] bg-line-strong" : "h-[6px] w-[6px] bg-muted"}`} />
            <input
              className="min-w-0 flex-1 rounded-[var(--radius-sm)] bg-transparent px-1.5 py-1 text-[13.5px] text-ink outline-none hover:bg-sunken focus:bg-sunken"
              value={x.name}
              aria-label="Section name"
              onChange={(e) => onChange(sections.map((y) => (y.id === x.id ? { ...y, name: e.target.value } : y)))}
            />
            {depth === 0 && (
              <button
                type="button"
                onClick={() => {
                  const n = window.prompt(`A section inside ${x.name}:`);
                  if (n) add(x.id, n);
                }}
                className="rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
              >
                + inside
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const inside = sections.filter((y) => y.parentId === x.id).length;
                if (!inside || confirm(`Remove ${x.name} and the ${inside} section${inside === 1 ? "" : "s"} inside it? Their notes stay in the space.`)) {
                  onChange(removeSection(sections, x.id));
                }
              }}
              className="p-0.5 text-muted hover:text-ink md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
              aria-label={`Remove ${x.name}`}
            >
              <Icon name="x" size={13} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 py-1">
        <Icon name="plus" size={15} className="shrink-0 text-muted" />
        <input
          className="flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
          placeholder="Add a section"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(null, text);
              setText("");
            }
          }}
          onBlur={() => {
            add(null, text);
            setText("");
          }}
        />
      </div>
    </div>
  );
}

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

function HoursPicker({ hours, onChange }: { hours: Hours; onChange: (h: Hours) => void }) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <input type="time" step={900} className={inputClass} value={hours.start} onChange={(e) => e.target.value && onChange({ ...hours, start: e.target.value })} />
        <span className="text-[13px] text-muted">to</span>
        <input type="time" step={900} className={inputClass} value={hours.end} onChange={(e) => e.target.value && onChange({ ...hours, end: e.target.value })} />
      </div>
      <div className="flex gap-1">
        {WEEK_ORDER.map((d) => {
          const on = hours.days.includes(d);
          return (
            <button
              type="button"
              key={d}
              onClick={() => onChange({ ...hours, days: on ? hours.days.filter((x) => x !== d) : [...hours.days, d] })}
              className={`h-9 flex-1 rounded-[var(--radius-sm)] text-[13px] font-medium transition-colors ${on ? "bg-accent text-accent-ink" : "bg-sunken text-muted hover:text-ink"}`}
              aria-pressed={on}
            >
              {DAY_LETTERS[d]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FolderEditor({ folderId, onClose }: { folderId?: string; onClose: () => void }) {
  const state = useAppState();
  const existing = folderId ? state.folders.find((f) => f.id === folderId) : undefined;
  const [name, setName] = useState(existing?.name ?? "");

  const save = () => {
    if (!name.trim()) return;
    saveFolder({ id: existing?.id, name: name.trim() });
    onClose();
  };

  return (
    <Sheet
      title={existing ? "Edit folder" : "New folder"}
      onClose={onClose}
      footer={
        <>
          {existing && (
            <button
              className={`${ghostButton} text-danger`}
              onClick={() => {
                if (confirm(`Delete the folder "${existing.name}"? Its lists stay, just ungrouped.`)) {
                  deleteFolder(existing.id);
                  onClose();
                }
              }}
            >
              <Icon name="trash" />
            </button>
          )}
          <div className="flex-1" />
          <button className={ghostButton} onClick={onClose}>Cancel</button>
          <button className={primaryButton} onClick={save}>Save</button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Name">
          <input className={inputClass} value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder="e.g. Business" />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
