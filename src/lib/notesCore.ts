/**
 * Notes: the plain parts with no browser or Supabase in them, so the app, the tests and the laptop scripts
 * (notes into repo folders, agents writing up notes) all share them.
 */

export type NoteType = "note" | "session" | "decision" | "evidence" | "agent" | "day";
export type Feeling = "good" | "okay" | "stuck" | "drained";
/** What a note of yours was for: written during a block, after finishing one, or neither. */
export type MadeFor = "random" | "while" | "after";

export const MADE_FOR_WORD: Record<MadeFor, string> = { random: "Random", while: "While doing", after: "After finishing" };

/** The kinds Claude and the agents write. Your own note box doesn't offer them. */
export const CLAUDE_KINDS: NoteType[] = ["decision", "evidence", "agent"];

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
  /** What it was for, set when it's saved. Notes from before 10 Dec 2026 have none. */
  made_for?: MadeFor | null;
  /** The block it was written during or after, and its title then (blocks get cleared out, the label stays). */
  block_id?: string | null;
  block_title?: string | null;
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
  /** What Claude and the agents wrote: their notes, decisions and evidence. */
  fromClaude?: boolean;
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
      (!f.withPictures || n.images.length > 0) &&
      (!f.fromClaude || n.author !== "me" || CLAUDE_KINDS.includes(n.kind)),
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

// ---------- the build log: notes written under each task's header in the repo's own notes file ----------

/** The step number at the start of a task, e.g. "AW 2.3" from "AW 2.3 Try the API by hand". */
export function taskCode(title: string): string | null {
  const m = title.trim().match(/^([A-Za-z]{1,5}\s?\d+(?:\.\d+)*)(?=\s|:|$)/);
  return m ? m[1].replace(/\s+/, " ").toUpperCase() : null;
}

export interface BuildLogEntry {
  /** The note's id: written once, marked so it is never written twice. */
  id: string;
  /** The task's title, used as the header when the file has none for it yet. */
  header: string;
  body: string;
  /** Picture paths, relative to the notes file. */
  images: string[];
}

const marker = (id: string) => `<!-- planner:${id} -->`;
const END_MARKER = "<!-- /planner -->";

/**
 * Adds planner notes to a hand-written build log without touching anything already in it. Each note goes at the
 * end of the "## " section whose header starts with the same step number (AW 2.3), or whose text matches the task,
 * and gets a new "## <task>" header at the bottom if there's none. A hidden marker stops it being added twice, so
 * edits made in the file afterwards are kept.
 */
export function mergeBuildLog(text: string, entries: BuildLogEntry[]): { text: string; added: number } {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  let lines = text.split(/\r?\n/);
  let added = 0;
  for (const e of entries) {
    if (lines.some((l) => l.includes(marker(e.id)))) continue;
    const block = [
      marker(e.id),
      ...e.images.flatMap((p, i) => [`![picture ${i + 1}](${p})`, ""]),
      ...e.body
        .trim()
        .split(/\r?\n/)
        .map((l) => (l.trim() ? `    ${l}` : "")),
      END_MARKER,
    ];
    const code = taskCode(e.header);
    const norm = (s: string) => s.replace(/^##\s+/, "").trim().toLowerCase();
    const at = lines.findIndex(
      (l) => /^##\s/.test(l) && ((code && taskCode(l.replace(/^##\s+/, "")) === code) || norm(l) === e.header.trim().toLowerCase()),
    );
    if (at < 0) {
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      lines = [...lines, "", `## ${e.header.trim()}`, "", ...block, ""];
    } else {
      let end = lines.findIndex((l, i) => i > at && /^##?\s/.test(l));
      if (end < 0) end = lines.length;
      let last = end;
      while (last > at + 1 && !lines[last - 1].trim()) last--;
      lines = [...lines.slice(0, last), "", ...block, "", ...lines.slice(end)];
    }
    added++;
  }
  return { text: lines.join(nl), added };
}

export interface BuildLogSection {
  /** The step number, e.g. "AW 2.1". */
  code: string;
  header: string;
  /** His words under the header, with the 4-space indent taken off. Planner-added blocks left out. */
  body: string;
  /** Picture paths as written in the file, relative to it. */
  images: string[];
}

/**
 * Reads a hand-written build log back: each "## AW x.y ..." section with something written under it. Blocks the
 * planner added (between its markers) are left out, so a note never comes back as a second copy.
 */
export function parseBuildLog(text: string): BuildLogSection[] {
  const out: BuildLogSection[] = [];
  const lines = text.split(/\r?\n/);
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^```/.test(lines[i])) inFence = !inFence;
    if (inFence || !/^##\s/.test(lines[i])) continue;
    const header = lines[i].replace(/^##\s+/, "").trim();
    const code = taskCode(header);
    if (!code) continue;
    const words: string[] = [];
    const images: string[] = [];
    let inPlanner = false;
    let j = i + 1;
    for (; j < lines.length && !/^##?\s/.test(lines[j]); j++) {
      const l = lines[j];
      if (l.includes("<!-- planner:")) inPlanner = true;
      if (inPlanner) {
        if (l.includes(END_MARKER)) inPlanner = false;
        continue;
      }
      const pic = l.match(/^\s*!\[[^\]]*\]\(([^)]+)\)\s*$/);
      if (pic) images.push(pic[1].trim());
      else words.push(l);
    }
    i = j - 1;
    while (words.length && !words[0].trim()) words.shift();
    while (words.length && !words[words.length - 1].trim()) words.pop();
    const body = words.map((l) => l.replace(/^ {4}/, "").replace(/\s+$/, "")).join("\n");
    if (body.trim() || images.length) out.push({ code, header, body, images });
  }
  return out;
}
