import type { Priority, Routine, RoutineFreq } from "./types";

/**
 * Turns a calendar file (.ics) of repeating blocks into routines.
 * Weekly repeats become "certain days" routines at the same time; the rules below decide which
 * are locked, which lists they belong to, and which give way (breaks, lunch, dinner).
 */

export interface IcsEvent {
  summary: string;
  description: string;
  startDay: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endDay: string;
  endTime: string;
  byDay: number[] | null; // weekly repeat days, 0 = Sunday
  free: boolean; // marked "free" / transparent
  alarm: number | null; // minutes before
}

export type RoutineDraft = Omit<Routine, "id" | "createdAt" | "listId"> & { listName: string };

const DAY_CODES: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

const unescape = (v: string) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();

export function parseIcs(text: string): IcsEvent[] {
  // Long lines are folded onto the next line with a leading space.
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const events: IcsEvent[] = [];
  let cur: Partial<IcsEvent> | null = null;
  let inAlarm = false;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = { description: "", byDay: null, free: false, alarm: null };
      continue;
    }
    if (line === "END:VEVENT") {
      if (cur?.summary && cur.startDay && cur.startTime && cur.endDay && cur.endTime) events.push(cur as IcsEvent);
      cur = null;
      continue;
    }
    if (!cur) continue;
    if (line === "BEGIN:VALARM") inAlarm = true;
    if (line === "END:VALARM") inAlarm = false;

    const i = line.indexOf(":");
    if (i < 0) continue;
    const name = line.slice(0, i).split(";")[0].toUpperCase();
    const value = line.slice(i + 1);

    if (inAlarm) {
      if (name === "TRIGGER") {
        const m = /-P(?:T)?(?:(\d+)H)?(?:(\d+)M)?/.exec(value);
        if (m) cur.alarm = Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
      }
      continue;
    }
    if (name === "SUMMARY") cur.summary = unescape(value);
    else if (name === "DESCRIPTION") cur.description = unescape(value);
    else if (name === "DTSTART" || name === "DTEND") {
      const m = /(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(value);
      if (!m) continue;
      const day = `${m[1]}-${m[2]}-${m[3]}`;
      const time = m[4] ? `${m[4]}:${m[5]}` : "00:00";
      if (name === "DTSTART") Object.assign(cur, { startDay: day, startTime: time });
      else Object.assign(cur, { endDay: day, endTime: time });
    } else if (name === "RRULE") {
      const by = /BYDAY=([A-Z,]+)/.exec(value);
      if (/FREQ=WEEKLY/.test(value) && by) cur.byDay = by[1].split(",").map((d) => DAY_CODES[d]).filter((d) => d !== undefined);
      else if (/FREQ=DAILY/.test(value)) cur.byDay = [0, 1, 2, 3, 4, 5, 6];
    } else if (name === "TRANSP") cur.free = value.trim() === "TRANSPARENT";
  }
  return events;
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const toTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** "Travinyx check: enquiries, follow-ups, top 3" → steps. Also short comma lists in the description. */
function checklistFrom(title: string, description: string): string[] {
  const split = (s: string) =>
    s
      .replace(/\.$/, "")
      .split(/\s*,\s*|\s+\+\s+/)
      .map((x) => x.trim())
      .filter(Boolean);
  // Brackets mean the commas are part of one item, e.g. "mark weekly levels (PWH/PWL, daily levels)".
  const balanced = (x: string) => (x.match(/\(/g) ?? []).length === (x.match(/\)/g) ?? []).length;
  const afterColon = title.includes(":") ? split(title.slice(title.indexOf(":") + 1)) : [];
  if (afterColon.length >= 2 && afterColon.every((x) => x.length <= 40 && balanced(x))) return afterColon;
  const fromDesc = description && !description.includes(". ") ? split(description) : [];
  if (fromDesc.length >= 3 && fromDesc.every((x) => x.length <= 40)) return fromDesc;
  return [];
}

/** David's rules: what's locked, which list, what gives way. */
function classify(title: string, free: boolean) {
  const t = title.toLowerCase();
  const sleep = /\bsleep\b/.test(t);
  const giveWay = free || /^(break|lunch|dinner)\b/.test(t);
  const locked =
    sleep ||
    /cold call/.test(t) ||
    /trading prep/.test(t) ||
    /mark (weekly )?levels/.test(t) ||
    /bias \+ scenarios/.test(t);
  const listName = /job/.test(t)
    ? "Career"
    : /week review|plan next week/.test(t)
      ? "Travinyx"
      : /trading|systematic/.test(t)
      ? "Trading"
      : /cold call|travinyx|post|socials|follow-up|week review|plan next week|build block/.test(t)
        ? "Travinyx"
        : "Personal";
  const holdsTasks = /travinyx building|systematic trading dev|build block|job applications/.test(t);
  // High: the things the day is built around. Low: nice to keep, first to give way. Breaks and meals: none.
  const priority: Priority = giveWay
    ? 0
    : sleep || locked || /trading active|job applications/.test(t)
      ? 3
      : /socials|schedule (today's 3 )?posts/.test(t)
        ? 1
        : 2;
  return { sleep, giveWay, locked, listName, holdsTasks, priority };
}

export function routinesFromIcs(events: IcsEvent[]): { routines: RoutineDraft[]; skipped: string[] } {
  const routines: RoutineDraft[] = [];
  const skipped: string[] = [];

  for (const e of events) {
    if (!e.byDay?.length) {
      skipped.push(e.summary); // one-off events aren't routines
      continue;
    }
    const { giveWay, locked, listName, holdsTasks, priority } = classify(e.summary, e.free);
    const start = toMin(e.startTime);
    let end = toMin(e.endTime);
    const crosses = e.endDay > e.startDay;
    if (crosses) end += 1440;

    // A block past midnight (Sun 23:30 to Mon 8:00) becomes two: the bit before midnight and the bit after.
    const pieces: { days: number[]; from: number; to: number }[] =
      crosses && start > 0 && end > 1440
        ? [
            { days: e.byDay, from: start, to: 1440 },
            { days: e.byDay.map((d) => (d + 1) % 7), from: 0, to: end - 1440 },
          ]
        : [{ days: e.byDay, from: start, to: Math.min(end, 1440) }];

    for (const p of pieces) {
      const duration = p.to - p.from;
      if (duration <= 0) continue;
      const freq: RoutineFreq = p.days.length === 7 ? { type: "daily" } : { type: "days", days: [...p.days].sort() };
      // Locked: exactly its slot. Breaks: a little either side. Everything else: anywhere that day,
      // fenced in by sleep (which is locked).
      const window = locked
        ? { start: toTime(p.from), end: toTime(p.to) }
        : giveWay
          ? { start: toTime(clamp(p.from - 30, 0, 1440)), end: toTime(clamp(p.to + 90, 0, 1440)) }
          : { start: toTime(Math.min(p.from, 6 * 60)), end: toTime(Math.max(p.to, 23 * 60 + 30)) };
      routines.push({
        title: e.summary,
        listName,
        duration,
        freq,
        window,
        ideal: toTime(p.from),
        priority,
        active: true,
        locked,
        checklist: checklistFrom(e.summary, e.description),
        notes: e.description,
        reminders: e.alarm === null ? [] : [e.alarm],
        holdsTasks,
      });
    }
  }
  return { routines, skipped };
}
