/**
 * The small notes Claude and Codex keep for each other, one file per subject, turned into the sections of the
 * Claude + Codex page. The files live on the laptop (the shared/ folder of Claude's notes) and are sent up by
 * scripts/shared-notes.mjs. Plain text in, plain data out, so it can be tested on its own.
 */

export interface SharedFile {
  /** "trading.md", or "daily/2026-12-18-codex.md" for what one of them learned that day. */
  name: string;
  body: string;
  updated_at: string;
}

export type Who = "Claude" | "Codex";

export interface Subject {
  key: string;
  name: string;
  color: string;
  learned: { who: Who; text: string }[];
  /** "19 Dec 2026", from the "Where we are" heading. */
  asOf: string;
  now: string[];
  next: string[];
  waiting: string[];
  /** Any other heading in the file (Found lately, Rules...). */
  more: { title: string; lines: string[] }[];
}

const DAILY = /^daily\/(\d{4}-\d{2}-\d{2})-(claude|codex)\.md$/;

/** The order they always show in, with the colours the planner already uses for them. New subjects go after these. */
const KNOWN: [string, string][] = [
  ["kash-motors", "#8a5cc2"],
  ["travinyx", "#2f5bd8"],
  ["job-search", "#3a8fb7"],
  ["data-projects", "#2f8f7a"],
  ["trading", "#c4622d"],
  ["laptop-and-server", "#6b7686"],
  ["planner", "#b0832a"],
];
const SPARE = ["#b8476e", "#4f9a55", "#9a9a2f", "#c8442f"];

const clean = (s: string) => s.replace(/`/g, "").replace(/\*\*/g, "").trim();
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The bullets or numbered lines under a heading. A line that carries on over two lines is joined up. */
function items(block: string): string[] {
  const out: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    const m = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (m) out.push(m[1]);
    else if (line.trim()) {
      if (out.length && /^\s/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
      else out.push(line.trim());
    }
  }
  return out.map(clean).filter(Boolean);
}

function parseSubject(key: string, body: string, color: string): Subject {
  const s: Subject = { key, name: "", color, learned: [], asOf: "", now: [], next: [], waiting: [], more: [] };
  const [top, ...blocks] = body.split(/^##\s+/m);
  // "# Kash Motors (Nestor)" is just "Kash Motors" on the page.
  s.name = clean((/^#\s+(.*)$/m.exec(top)?.[1] ?? key.replace(/-/g, " ")).replace(/\(.*?\)/g, ""));
  for (const b of blocks) {
    const nl = b.indexOf("\n");
    const title = clean(nl < 0 ? b : b.slice(0, nl));
    const lines = items(nl < 0 ? "" : b.slice(nl + 1));
    if (/^where we are/i.test(title)) {
      s.now = lines;
      s.asOf = /\((\d{1,2} \w+ \d{4})/.exec(title)?.[1] ?? "";
    } else if (/^next/i.test(title)) s.next = lines;
    else if (/^waiting on/i.test(title)) s.waiting = lines;
    // File paths for the two of them, no use on a phone.
    else if (!/^full detail/i.test(title) && lines.length) s.more.push({ title, lines });
  }
  return s;
}

/** The days either of them wrote something, newest first. */
export function learnedDays(files: SharedFile[]): string[] {
  const days = files.filter((f) => f.body.trim()).map((f) => DAILY.exec(f.name)?.[1]);
  return [...new Set(days.filter((d): d is string => !!d))].sort().reverse();
}

/** Every subject with what was learned about it on `day`. A line with no subject on it goes in "Everything else". */
export function subjects(files: SharedFile[], day: string | null): Subject[] {
  const rank = new Map(KNOWN.map(([k], i) => [k, i]));
  const colors = new Map(KNOWN);
  let spare = 0;
  const list = files
    .filter((f) => /^[a-z0-9-]+\.md$/.test(f.name))
    .map((f) => ({ key: f.name.slice(0, -3), body: f.body }))
    .sort((a, b) => (rank.get(a.key) ?? 99) - (rank.get(b.key) ?? 99) || a.key.localeCompare(b.key))
    .map((f) => parseSubject(f.key, f.body, colors.get(f.key) ?? SPARE[spare++ % SPARE.length]));

  const rest: Subject = { ...parseSubject("other", "# Everything else", "#8a847b") };
  for (const who of ["claude", "codex"] as const) {
    const file = files.find((f) => f.name === `daily/${day}-${who}.md`);
    for (const line of file ? items(file.body) : []) {
      const i = line.indexOf(":");
      const label = i > 0 ? norm(line.slice(0, i)) : "";
      const s = label ? list.find((x) => norm(x.name) === label || norm(x.key) === label) : undefined;
      (s ?? rest).learned.push({ who: who === "claude" ? "Claude" : "Codex", text: s ? line.slice(i + 1).trim() : line });
    }
  }
  return rest.learned.length ? [...list, rest] : list;
}
