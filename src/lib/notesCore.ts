/**
 * Notes: the plain parts with no browser or Supabase in them, so the app, the tests and the laptop scripts
 * (notes into repo folders, agents writing up notes) all share them.
 */

export type NoteType = "note" | "session" | "decision" | "evidence" | "agent" | "day";
export type Feeling = "good" | "okay" | "stuck" | "drained";

export interface NoteImage {
  /** Where it is in the private "notes" bucket. Empty until uploaded. */
  path: string;
  w: number;
  h: number;
  /** The picture itself, on this device only, until it's uploaded. */
  local?: string;
}

/** One note. Column names match the notes table. */
export interface Note {
  id: string;
  /** The space (a list id) it belongs to. */
  space_id: string | null;
  /** The section inside the space (Leads, Gold...). Empty = the space itself. */
  section_id: string | null;
  project_id: string | null;
  /** The project's part (Feature id). */
  part_id: string | null;
  /** The task it was written about. */
  task_id: string | null;
  /** "me", "claude", or an agent's name. */
  author: string;
  kind: NoteType;
  /** A decision's short name. */
  title: string | null;
  /** The words as written. Agents never change these. */
  body: string;
  /** Claude's write-up, shown under the words. */
  tidy: string | null;
  feeling: Feeling | null;
  /** The day an end-of-day entry is about. */
  day: string | null;
  images: NoteImage[];
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export const FEELINGS: { value: Feeling; label: string }[] = [
  { value: "good", label: "Good" },
  { value: "okay", label: "Okay" },
  { value: "stuck", label: "Stuck" },
  { value: "drained", label: "Drained" },
];

export const NOTE_TYPE_NAMES: Record<NoteType, string> = {
  note: "Note",
  session: "Session",
  decision: "Decision",
  evidence: "Evidence",
  agent: "Agent note",
  day: "End of day",
};

/**
 * Put notes from the server into this device's copy. A note changed here and not uploaded yet keeps this
 * device's version (it uploads next); everything else takes the server's.
 */
export function mergeNotes(local: Note[], incoming: Note[], pending: Set<string>): Note[] {
  const byId = new Map(local.map((n) => [n.id, n]));
  for (const n of incoming) {
    if (pending.has(n.id) && byId.has(n.id)) continue;
    byId.set(n.id, { ...n, images: Array.isArray(n.images) ? n.images : [] });
  }
  return [...byId.values()];
}

export interface NoteFilter {
  space?: string;
  /** Any of these sections (a section and the ones inside it). */
  sections?: string[];
  project?: string;
  part?: string | null;
  types?: NoteType[];
  author?: "me" | "agents";
  withPictures?: boolean;
}

/** The notes that match, in the order given. */
export function filterNotes(notes: Note[], f: NoteFilter): Note[] {
  return notes.filter(
    (n) =>
      (!f.space || n.space_id === f.space) &&
      (!f.sections || (!!n.section_id && f.sections.includes(n.section_id))) &&
      (!f.project || n.project_id === f.project) &&
      (f.part === undefined || n.part_id === f.part) &&
      (!f.types || f.types.includes(n.kind)) &&
      (!f.author || (f.author === "me" ? n.author === "me" : n.author !== "me")) &&
      (!f.withPictures || n.images.length > 0),
  );
}

/** "Today", "Yesterday", or "Mon 23 Nov": the heading a note sits under in a feed. */
export function dayHeading(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const key = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (key(d) === key(now)) return "Today";
  if (key(d) === key(y)) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** Notes in feed order (newest first), cut into days. */
export function byDay(notes: Note[], now = new Date()): { heading: string; notes: Note[] }[] {
  const out: { heading: string; notes: Note[] }[] = [];
  for (const n of [...notes].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))) {
    const heading = dayHeading(n.created_at, now);
    const last = out[out.length - 1];
    if (last?.heading === heading) last.notes.push(n);
    else out.push({ heading, notes: [n] });
  }
  return out;
}

/** "3-build-the-warehouse" from "3. Build the warehouse": a file name for a part's notes. */
export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "notes"
  );
}

const who = (n: Note) => (n.author === "me" ? "David" : n.author === "claude" ? "Claude" : n.author);

const stamp = (iso: string) => {
  const d = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { ...o, timeZone: "Europe/London" });
  const day = `${part({ weekday: "short" })} ${part({ day: "numeric" })} ${part({ month: "short" })} ${part({ year: "numeric" })}`;
  const time = d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Europe/London" }).replace(" ", "");
  return `${day}, ${time}`;
};

/** One note as Markdown, the way it's written into a project's notes/ folder for Cursor. */
export function noteMarkdown(n: Note, ctx: { taskTitle?: string; partTitle?: string; imageName?: (i: number) => string } = {}): string {
  const lines = [`## ${stamp(n.created_at)}`];
  const meta = [NOTE_TYPE_NAMES[n.kind], ctx.partTitle, ctx.taskTitle].filter(Boolean).join(" · ");
  lines.push(meta);
  if (n.feeling) lines.push(`Feeling: ${n.feeling}`);
  lines.push("");
  if (n.kind === "decision" && n.title) lines.push(`**Decision: ${n.title}**`, "");
  lines.push(`**${who(n)}:** ${n.body.trim()}`);
  if (n.tidy) lines.push("", `**Claude's write-up:** ${n.tidy.trim()}`);
  n.images.forEach((_, i) => lines.push("", `![picture ${i + 1}](${ctx.imageName ? ctx.imageName(i) : `images/${n.id}-${i}.jpg`})`));
  return lines.join("\n");
}
