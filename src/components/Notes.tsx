"use client";

import { useRef, useState } from "react";
import { useAppState } from "@/lib/store";
import { fmtTime, hm } from "@/lib/dates";
import { projectColor } from "@/lib/projects";
import { findSection, sectionLabel, spacePlace } from "@/lib/spaces";
import { autoFor, blockChoices, blocksAt, forFields, forText, noteFor, stampLabel, type NoteFor } from "@/lib/madeFor";
import type { Block } from "@/lib/home";
import {
  FEELINGS,
  MADE_FOR_WORD,
  NOTE_TYPE_NAMES,
  addNote,
  byDay,
  deleteNote,
  pictureFromFile,
  updateNote,
  usePicture,
  type Feeling,
  type MadeFor,
  type Note,
  type NoteDraft,
  type NoteImage,
  type NoteType,
} from "@/lib/notes";
import type { AppState, Task } from "@/lib/types";
import { Icon } from "./Icon";
import { useNow, useUI } from "./ui";

/* ---------- small parts ---------- */

const TYPE_TONE: Record<NoteType, string> = {
  note: "bg-sunken text-ink-2",
  session: "bg-accent-soft text-accent",
  decision: "bg-[rgba(35,130,79,0.12)] text-[#23824f]",
  evidence: "bg-[rgba(154,91,0,0.1)] text-[#9a5b00]",
  agent: "bg-[rgba(108,79,208,0.12)] text-[#6c4fd0]",
  day: "bg-[rgba(108,79,208,0.12)] text-[#6c4fd0]",
};

const FEELING_TONE: Record<Feeling, string> = {
  good: "bg-[rgba(35,130,79,0.12)] text-[#23824f]",
  okay: "bg-sunken text-ink-2",
  stuck: "bg-[rgba(154,91,0,0.1)] text-[#9a5b00]",
  drained: "bg-[rgba(196,36,42,0.1)] text-danger",
};

const pill = "inline-flex items-center rounded-full px-2 py-[1px] text-[11px] font-semibold";

const FOR_TONE: Record<MadeFor, string> = {
  random: "bg-sunken text-ink-2",
  while: "bg-accent-soft text-accent",
  after: "bg-[rgba(35,130,79,0.12)] text-[#23824f]",
};

/** "While doing: AW 1.3 Write down..." as a small pill. A button when it can be changed. */
export function ForPill({ f, onClick, title, suffix }: { f: NoteFor; onClick?: () => void; title?: string; suffix?: string }) {
  const text = forText(f) + (suffix ? ` · ${suffix}` : "");
  const cls = `inline-flex h-[20px] max-w-[280px] min-w-0 items-center gap-[5px] rounded-full px-2 text-[11.5px] font-medium ${FOR_TONE[f.kind]}`;
  const inner = (
    <>
      <i className="h-[6px] w-[6px] shrink-0 rounded-full bg-current" aria-hidden />
      <span className="truncate">{text}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} hover:brightness-95`} title={title ?? `${text}. Tap to change it.`}>
      {inner}
    </button>
  ) : (
    <span className={cls} title={title ?? text}>
      {inner}
    </span>
  );
}

/** Change what a saved note was for: the block on when you wrote it, or the last one you'd finished. */
function FixFor({ note, label, onDone }: { note: Note; label: NoteFor; onDone: () => void }) {
  const state = useAppState();
  const at = blocksAt(state, note.created_at);
  const known = label.kind !== "random" && label.block ? { id: note.block_id ?? note.task_id ?? "", title: label.block } : null;
  const asPick = (b: Block | null) => (b ? { id: b.task.id, title: b.task.title } : known);
  const options: { kind: MadeFor; block: { id: string; title: string } | null }[] = [
    { kind: "random", block: null },
    { kind: "while", block: asPick(at.on) },
    { kind: "after", block: asPick(at.done) },
  ];
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="What it was for">
      {options.map((o) => {
        const on = o.kind === label.kind;
        return (
          <button
            key={o.kind}
            type="button"
            onClick={() => {
              updateNote(note.id, forFields(o.kind, o.block));
              onDone();
            }}
            aria-pressed={on}
            className={`max-w-[300px] truncate rounded-full border px-2.5 py-[3px] text-[12px] ${on ? "border-ink bg-ink text-canvas" : "border-line-strong text-ink-2 hover:bg-hover"}`}
          >
            {o.kind === "random" ? "Random" : o.block ? `${MADE_FOR_WORD[o.kind]}: ${o.block.title}` : `${MADE_FOR_WORD[o.kind]} a block`}
          </button>
        );
      })}
    </div>
  );
}

export function FeelingChips({ value, onChange }: { value: Feeling | null; onChange: (f: Feeling | null) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="How it felt">
      {FEELINGS.map((f) => (
        <button
          key={f.value}
          type="button"
          onClick={() => onChange(value === f.value ? null : f.value)}
          aria-pressed={value === f.value}
          className={`rounded-full border px-3 py-[3px] text-[12.5px] transition-colors ${
            value === f.value ? "border-accent bg-accent-soft font-medium text-accent" : "border-line-strong text-muted hover:text-ink"
          }`}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

/** A note's picture. Tap to see it full size. */
function Picture({ img, className = "" }: { img: NoteImage; className?: string }) {
  const url = usePicture(img);
  const [big, setBig] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => url && setBig(true)}
        className={`block overflow-hidden rounded-[var(--radius-md)] border border-line bg-sunken ${className}`}
        style={{ aspectRatio: `${img.w} / ${img.h}` }}
        aria-label="Open picture"
      >
        {url && <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />}
      </button>
      {big && url && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(10,14,20,0.82)] p-4" onClick={() => setBig(false)} role="dialog" aria-label="Picture">
          <img src={url} alt="" className="max-h-full max-w-full rounded-[var(--radius-md)] shadow-[var(--shadow-float)]" />
        </div>
      )}
    </>
  );
}

const who = (n: Note) => (n.author === "me" ? "You" : n.author === "claude" ? "Claude" : n.author);

function Avatar({ note, size = 32 }: { note: Note; size?: number }) {
  const me = note.author === "me";
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${me ? "bg-accent-soft text-accent" : "bg-[rgba(108,79,208,0.12)] text-[#6c4fd0]"}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {me ? <Icon name="user" size={Math.round(size * 0.5)} /> : who(note).slice(0, 1).toUpperCase()}
    </span>
  );
}

/** What a note is linked to: project, part and task, for the chip under it. */
export function noteLinks(state: AppState, n: Note) {
  const project = n.project_id ? (state.projects ?? []).find((p) => p.id === n.project_id) : undefined;
  const part = project && n.part_id ? project.features.find((f) => f.id === n.part_id) : undefined;
  const task = n.task_id ? state.tasks.find((t) => t.id === n.task_id) : undefined;
  return { project, part, task };
}

/* ---------- one note ---------- */

/** Long notes (imported calls, write-ups pasted in) show this many lines until opened. */
const LONG_LINES = 9;

export function NotePost({
  note,
  compact = false,
  showSpace = false,
  where = null,
}: {
  note: Note;
  compact?: boolean;
  showSpace?: boolean;
  /** The section it sits in, when the feed shows more than one ("Gold › My calls"). */
  where?: string | null;
}) {
  const state = useAppState();
  const ui = useUI();
  const { project, part, task } = noteLinks(state, note);
  const space = showSpace && note.space_id ? state.lists.find((l) => l.id === note.space_id) : undefined;
  const spaceSection = space ? sectionLabel(space, note.section_id) : null;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.body);
  const long = !compact && (note.body.split("\n").length > LONG_LINES || note.body.length > 900);
  const [opened, setOpened] = useState(false);
  const [fixing, setFixing] = useState(false);
  const time = fmtTime(hm(new Date(note.created_at)));
  const label = noteFor(note, state);

  return (
    <article className={`group grid ${compact ? "grid-cols-[26px_minmax(0,1fr)] gap-2.5 py-2.5" : "grid-cols-[32px_minmax(0,1fr)] gap-3 py-3"}`}>
      <Avatar note={note} size={compact ? 26 : 32} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b className="text-[13.5px] font-semibold">{who(note)}</b>
          <span className={`${pill} ${TYPE_TONE[note.kind]}`}>{NOTE_TYPE_NAMES[note.kind]}</span>
          <time className="text-[12px] text-muted">{time}</time>
          {label && <ForPill f={label} onClick={() => setFixing((x) => !x)} />}
          {note.feeling && <span className={`${pill} ${FEELING_TONE[note.feeling]}`}>{FEELINGS.find((f) => f.value === note.feeling)?.label}</span>}
          {space && (
            <button onClick={() => ui.go(spacePlace(space.id, findSection(space, note.section_id)?.id))} className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted hover:text-ink">
              <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: space.color }} />
              <span className="truncate">{spaceSection ? `${space.name} › ${spaceSection}` : space.name}</span>
            </button>
          )}
          {!space && where && <span className="truncate text-[12px] text-muted">{where}</span>}
          {/* Only your own words can be edited. Any note can be deleted: it's your planner. */}
          {!editing && (
            <span className="ml-auto flex gap-0.5 md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100">
              {note.author === "me" && (
                <button onClick={() => setEditing(true)} className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="Edit note">
                  <Icon name="edit" size={13} />
                </button>
              )}
              <button
                onClick={() => window.confirm("Delete this note? It goes from every device.") && deleteNote(note.id)}
                className="rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-danger"
                aria-label="Delete note"
              >
                <Icon name="trash" size={13} />
              </button>
            </span>
          )}
        </div>
        {fixing && label && <FixFor note={note} label={label} onDone={() => setFixing(false)} />}

        {editing ? (
          <div className="mt-1.5">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={Math.min(10, Math.max(3, text.split("\n").length + 1))}
              className="w-full resize-y rounded-[var(--radius-md)] border border-line-strong bg-surface px-3 py-2 text-[14px] leading-relaxed outline-none focus:border-accent"
              autoFocus
            />
            <div className="mt-1.5 flex gap-1.5">
              <button
                onClick={() => {
                  updateNote(note.id, { body: text });
                  setEditing(false);
                }}
                className="rounded-[var(--radius-sm)] bg-accent px-3 py-1 text-[12.5px] font-semibold text-accent-ink"
              >
                Save
              </button>
              <button onClick={() => (setText(note.body), setEditing(false))} className="rounded-[var(--radius-sm)] px-3 py-1 text-[12.5px] text-muted hover:bg-hover">
                Cancel
              </button>
            </div>
          </div>
        ) : note.kind === "decision" && note.title ? (
          <div className="mt-1.5 rounded-[var(--radius-md)] border border-line border-l-[3px] border-l-[#23824f] bg-surface px-3.5 py-2.5">
            <p className="text-[14px] font-semibold">{note.title}</p>
            {note.body && <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-2">{note.body}</p>}
          </div>
        ) : (
          note.body && (
            <>
              <p
                className={`mt-1 whitespace-pre-wrap break-words ${compact ? "text-[13px] leading-[19px]" : "text-[14px] leading-[21px]"}`}
                style={long && !opened ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: LONG_LINES, overflow: "hidden" } : undefined}
              >
                {note.body}
              </p>
              {long && (
                <button onClick={() => setOpened((o) => !o)} className="mt-1 text-[12.5px] font-medium text-accent hover:underline">
                  {opened ? "Show less" : "Show all"}
                </button>
              )}
            </>
          )
        )}

        {note.images.length > 0 && (
          <div className={`mt-2 grid gap-2 ${note.images.length === 1 ? (compact ? "max-w-full" : "max-w-[320px]") : "grid-cols-2 sm:grid-cols-3"}`}>
            {note.images.map((img, i) => (
              <Picture key={img.path || i} img={img} className="w-full" />
            ))}
          </div>
        )}

        {note.tidy && (
          <div className="mt-2 rounded-r-[var(--radius-md)] border-l-[3px] border-[#6c4fd0] bg-[rgba(108,79,208,0.06)] px-3 py-2">
            <p className="mb-0.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#6c4fd0]">Claude&apos;s write-up, for the next agent</p>
            <p className={`whitespace-pre-wrap ${compact ? "text-[12.5px] leading-[18px]" : "text-[13px] leading-[19px]"} text-ink-2`}>{note.tidy}</p>
          </div>
        )}

        {(project || task) && (
          <button
            onClick={() => (project ? ui.go(`project:${project.id}${part ? `/${part.id}` : ""}`) : task && ui.openEdit(task.id))}
            className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-sm)] border border-line bg-surface px-2 py-[3px] text-left text-[12px] text-muted hover:text-ink"
          >
            {project && <span className="h-[8px] w-[8px] shrink-0 rounded-[2px]" style={{ background: projectColor(project, state.projects ?? []) }} />}
            <span className="truncate">{[project?.name, part?.title, task?.title].filter(Boolean).join(" · ")}</span>
          </button>
        )}
      </div>
    </article>
  );
}

/* ---------- a feed ---------- */

export function NoteFeed({
  notes,
  empty,
  compact = false,
  showSpace = false,
  where,
}: {
  notes: Note[];
  empty: React.ReactNode;
  compact?: boolean;
  showSpace?: boolean;
  /** Which section each note sits in, for a space's feed. */
  where?: (n: Note) => string | null;
}) {
  if (!notes.length) return <div className="py-8 text-center text-[13.5px] text-muted">{empty}</div>;
  return (
    <div>
      {byDay(notes).map((g) => (
        <section key={g.heading}>
          <h3 className="mb-0.5 mt-4 flex items-center gap-3 text-[12px] font-semibold text-muted after:h-px after:flex-1 after:bg-line first:mt-1">{g.heading}</h3>
          {g.notes.map((n) => (
            <NotePost key={n.id} note={n} compact={compact} showSpace={showSpace} where={where?.(n) ?? null} />
          ))}
        </section>
      ))}
    </div>
  );
}

/* ---------- writing one ---------- */

const PLACEHOLDER: Partial<Record<NoteType, string>> = {
  session: "How did it go? Write it how you'd say it.",
  note: "Write a note...",
  decision: "Why? What made you pick it?",
  evidence: "What did you find? Add a screenshot if you've got one.",
  day: "How was today? A few lines is enough.",
};

/** The block a pick points at: the one picked, or the one the clock suggests. */
function pickedBlock(kind: MadeFor, blockId: string | null, c: ReturnType<typeof blockChoices>): Block | null {
  if (kind === "random") return null;
  const from = kind === "while" ? c.all : c.done;
  return from.find((b) => b.task.id === blockId) ?? (kind === "while" ? c.on ?? c.next ?? c.all[0] : c.done[0]) ?? null;
}

const span = (b: Block) => `${fmtTime(hm(new Date(b.start)))} to ${fmtTime(hm(new Date(b.end)))}`;

export function NoteComposer({
  defaults,
  types = ["session", "note"],
  linkTask,
  placeholder,
  autoFocus,
  compact = false,
  onPosted,
  className = "",
  stamp = "pill",
  above,
}: {
  /** Where the note goes: space, project, part. */
  defaults: Omit<NoteDraft, "body">;
  types?: NoteType[];
  /** The task it links to unless you take the link off (usually the block on now). */
  linkTask?: Task;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  onPosted?: (n: Note) => void;
  className?: string;
  /** "full": the time and what it's for sit open above the box (the Write a note sheet). "pill": a pill that opens it. */
  stamp?: "full" | "pill";
  /** Shown between the stamp and the box (the sheet's Space picker). */
  above?: React.ReactNode;
}) {
  const state = useAppState();
  const now = useNow();
  const [type, setType] = useState<NoteType>(types[0]);
  const [body, setBody] = useState("");
  const [title, setTitle] = useState("");
  const [feeling, setFeeling] = useState<Feeling | null>(null);
  const [images, setImages] = useState<NoteImage[]>([]);
  const [linked, setLinked] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // What it's for: null follows the clock; a tap pins it.
  const [forPick, setForPick] = useState<{ kind: MadeFor; blockId: string | null } | null>(null);
  const [stampOpen, setStampOpen] = useState(stamp === "full");
  const file = useRef<HTMLInputElement>(null);
  const choices = blockChoices(state, now);
  const auto = autoFor(choices.on);
  const forKind = forPick?.kind ?? auto.kind;
  const forBlock = forPick ? pickedBlock(forPick.kind, forPick.blockId, choices) : auto.block;

  const canPost = !!body.trim() || images.length > 0 || (type === "decision" && !!title.trim()) || (!!feeling && (type === "session" || type === "day"));

  const post = () => {
    if (!canPost) return;
    const task = linked ? linkTask : undefined;
    // The clock is read again at Post: a box left open past the end of a block saves what's true now.
    const live = blockChoices(state, Date.now());
    const saved = forPick ? { kind: forPick.kind, block: pickedBlock(forPick.kind, forPick.blockId, live) } : autoFor(live.on);
    const n = addNote({
      ...defaults,
      kind: type,
      body: body.trim(),
      title: type === "decision" ? title.trim() || null : null,
      feeling: type === "session" || type === "day" ? feeling : null,
      images,
      task_id: task?.id ?? defaults.task_id ?? null,
      project_id: defaults.project_id ?? task?.projectId ?? null,
      part_id: defaults.part_id ?? (task && (!defaults.project_id || defaults.project_id === task.projectId) ? task.featureId ?? null : null),
      space_id: defaults.space_id ?? task?.listId ?? null,
      ...forFields(saved.kind, saved.block && { id: saved.block.task.id, title: saved.block.task.title }),
    });
    setBody("");
    setTitle("");
    setFeeling(null);
    setImages([]);
    setForPick(null);
    setStampOpen(stamp === "full");
    onPosted?.(n);
  };

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    try {
      const added = await Promise.all([...files].slice(0, 6).map(pictureFromFile));
      setImages((xs) => [...xs, ...added].slice(0, 6));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that picture.");
    }
  };

  const why = forPick
    ? null
    : auto.block
      ? `Picked from the clock: ${auto.block.task.title} is on now, so it's While doing.`
      : `Picked from the clock: nothing is on at ${fmtTime(hm(new Date(now)))}, so it's Random.`;

  const stampBox = stampOpen && (
    <div className="mb-2 rounded-[12px] border border-dashed border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent)_4%,var(--surface))] px-3 py-2.5">
      <div className="flex items-center gap-2 text-[13px]">
        <Icon name="clock" size={15} className="shrink-0 text-muted" />
        <b className="font-semibold">{stampLabel(now)}</b>
        <span className="text-muted">saved with the note</span>
        {stamp === "pill" && (
          <button type="button" onClick={() => setStampOpen(false)} className="ml-auto rounded-[var(--radius-sm)] p-1 text-muted hover:bg-hover hover:text-ink" aria-label="Close what it's for">
            <Icon name="x" size={13} />
          </button>
        )}
      </div>
      <div className="mb-1.5 mt-2.5 text-[12px] text-muted">What it&apos;s for</div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="What it's for">
        {(["random", "while", "after"] as MadeFor[]).map((k) => (
          <button
            key={k}
            type="button"
            disabled={k === "while" ? !choices.all.length : k === "after" ? !choices.done.length : false}
            onClick={() => setForPick({ kind: k, blockId: forKind === k ? forBlock?.task.id ?? null : null })}
            aria-pressed={forKind === k}
            className={`h-[30px] rounded-full border px-[11px] text-[12.5px] transition-colors disabled:opacity-40 ${
              forKind === k ? "border-ink bg-ink text-canvas" : "border-line-strong bg-surface text-ink-2 hover:text-ink"
            }`}
          >
            {k === "random" ? "Random" : `${MADE_FOR_WORD[k]} a block`}
          </button>
        ))}
        {forKind !== "random" && (forKind === "while" ? choices.all : choices.done).length > 0 && (
          <select
            aria-label="Which block"
            value={forBlock?.task.id ?? ""}
            onChange={(e) => setForPick({ kind: forKind, blockId: e.target.value })}
            className="h-[30px] min-w-0 max-w-full rounded-full border border-line-strong bg-surface px-2 text-[12.5px] text-ink"
          >
            {(forKind === "while" ? choices.all : choices.done).map((b) => (
              <option key={b.task.id} value={b.task.id}>
                {b.task.title} · {span(b)}
              </option>
            ))}
          </select>
        )}
      </div>
      {why && (
        <p className="mt-2 text-[12px] leading-[1.45] text-muted">
          {why} What you write in the &quot;Did you do it?&quot; check is After finishing. One tap changes it.
        </p>
      )}
    </div>
  );

  return (
    <div className={className}>
      {stampBox}
      {above}
      <div className="rounded-[var(--radius-lg)] border border-line-strong bg-surface shadow-[0_4px_16px_rgba(14,26,43,0.05)]">
        {type === "decision" && (
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="The decision, in a few words"
            className="w-full rounded-t-[var(--radius-lg)] border-b border-line bg-transparent px-3.5 pb-2 pt-3 text-[14px] font-semibold outline-none placeholder:font-normal placeholder:text-muted"
          />
        )}
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              post();
            }
          }}
          onPaste={(e) => {
            const pics = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (pics.length) {
              e.preventDefault();
              const dt = new DataTransfer();
              pics.forEach((f) => dt.items.add(f));
              void pick(dt.files);
            }
          }}
          autoFocus={autoFocus}
          rows={compact ? 2 : 3}
          placeholder={placeholder ?? PLACEHOLDER[type]}
          className="block w-full resize-none bg-transparent px-3.5 py-3 text-[14px] leading-[21px] outline-none placeholder:text-muted"
        />
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3.5 pb-2">
            {images.map((img, i) => (
              <span key={i} className="relative">
                <img src={img.local} alt="" className="h-16 w-auto rounded-[var(--radius-sm)] border border-line object-cover" />
                <button
                  onClick={() => setImages((xs) => xs.filter((_, j) => j !== i))}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-canvas"
                  aria-label="Take the picture off"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {(type === "session" || type === "day") && (
          <div className="px-3.5 pb-2.5">
            <FeelingChips value={feeling} onChange={setFeeling} />
          </div>
        )}
        {error && <p className="px-3.5 pb-2 text-[12.5px] text-danger">{error}</p>}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-2.5 py-2">
          {types.length > 1 &&
            types.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                aria-pressed={type === t}
                className={`rounded-full px-2.5 py-[3px] text-[12px] font-medium transition-colors ${type === t ? "bg-ink text-canvas" : "bg-sunken text-muted hover:text-ink"}`}
              >
                {NOTE_TYPE_NAMES[t]}
              </button>
            ))}
          <span className="flex-1" />
          {stamp === "pill" && (
            <ForPill
              f={{ kind: forKind, block: null }}
              suffix={fmtTime(hm(new Date(now)))}
              onClick={() => setStampOpen((o) => !o)}
              title={`${forBlock ? `${MADE_FOR_WORD[forKind]}: ${forBlock.task.title}` : MADE_FOR_WORD[forKind]}. Saved with the time. Tap to change it.`}
            />
          )}
          {linkTask && (
            <button
              type="button"
              onClick={() => setLinked(!linked)}
              title={linked ? "Linked to the block on now. Tap to unlink." : "Tap to link it to the block on now."}
              className={`flex max-w-[220px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-[3px] text-[12px] ${linked ? "border-line text-ink-2" : "border-dashed border-line text-muted line-through"}`}
            >
              <Icon name="link" size={12} />
              <span className="truncate">{linkTask.title}</span>
            </button>
          )}
          <input ref={file} type="file" accept="image/*" multiple className="hidden" onChange={(e) => (void pick(e.target.files), (e.target.value = ""))} />
          <button type="button" onClick={() => file.current?.click()} className="rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Add a picture" title="Add a picture (or paste one)">
            <Icon name="image" size={17} />
          </button>
          <button
            type="button"
            onClick={post}
            disabled={!canPost}
            className="rounded-[var(--radius-sm)] bg-accent px-3 py-[5px] text-[12.5px] font-semibold text-accent-ink transition disabled:opacity-40"
          >
            Post
          </button>
        </div>
      </div>
    </div>
  );
}
