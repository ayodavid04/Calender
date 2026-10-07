import { addMinutes, fmtTime } from "../lib/dates";
import { DEFAULT_SETTINGS, type AppState } from "../lib/types";

export interface DueNotification {
  /** Unique per reminder, so the same one is never sent twice. Moving a task gives new keys. */
  key: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Offset of `tz` from UTC at a given instant, in ms (e.g. +3600000 for London in summer). */
function tzOffset(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** "2026-10-06" + "14:00" in Europe/London → the real moment, as ms since epoch. */
export function localToUtc(day: string, time: string, tz: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = tzOffset(guess, tz);
  let utc = guess - first;
  const second = tzOffset(utc, tz);
  if (second !== first) utc = guess - second;
  return utc;
}

const minutesLabel = (m: number) => (m === 60 ? "1 hour" : m % 60 === 0 ? `${m / 60} hours` : `${m} min`);

/**
 * Everything that should have been sent between `now - lookbackMs` and `now`.
 * Reminders before each timed task, then "Did you do it?" when a flexible task ends,
 * asked again a few times if there's no answer.
 */
export function dueNotifications(state: AppState, now: number, lookbackMs = 3 * 60000): DueNotification[] {
  const settings = { ...DEFAULT_SETTINGS, ...state.settings };
  const tz = settings.timeZone;
  const out: DueNotification[] = [];
  const inWindow = (at: number) => at <= now && at > now - lookbackMs;

  for (const t of state.tasks) {
    if (t.status !== "todo" || !t.day || !t.time) continue;
    const start = localToUtc(t.day, t.time, tz);
    const end = start + t.duration * 60000;
    const list = state.lists.find((l) => l.id === t.listId);
    const when = `${fmtTime(t.time)} to ${fmtTime(addMinutes(t.time, t.duration))}${list ? ` · ${list.name}` : ""}`;

    for (const m of t.reminders ?? settings.reminders) {
      const at = start - m * 60000;
      if (!inWindow(at)) continue;
      out.push({
        key: `${t.id}:before${m}:${start}`,
        title: m === 0 ? `${t.title} starts now` : `${t.title} in ${minutesLabel(m)}`,
        body: when,
        url: "/",
        tag: t.id,
      });
    }

    if (t.kind === "flexible" && settings.askAfter) {
      for (let n = 0; n <= settings.followUps; n++) {
        const at = end + n * settings.followUpEvery * 60000;
        if (!inWindow(at)) continue;
        out.push({
          key: `${t.id}:ask${n}:${start}`,
          title: n === 0 ? `Did you do ${t.title}?` : `Still need an answer: ${t.title}`,
          body: "Tap to tell me. If you didn't, I'll find it a new time.",
          url: `/?checkin=${encodeURIComponent(t.id)}`,
          tag: t.id,
        });
      }
    }
  }
  return out;
}

