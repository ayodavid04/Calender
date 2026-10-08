import { addDays, addMinutes, fmtTime } from "../lib/dates";
import { DEFAULT_SETTINGS, type AppState, type Task } from "../lib/types";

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

const minutesLabel = (m: number) =>
  m >= 1440 && m % 1440 === 0 ? (m === 1440 ? "1 day" : `${m / 1440} days`) : m === 60 ? "1 hour" : m % 60 === 0 ? `${m / 60} hours` : `${m} min`;

/** An appointment: fixed and not part of a routine. */
export const isEvent = (t: Task) => t.kind === "fixed" && !t.routineId;

/**
 * Constant reminders: on for appointments and high priority one-off tasks unless the item says otherwise.
 * Routine slots keep their normal reminders only, or every high priority block would nag every day.
 */
export const nags = (t: Task) => t.nag ?? (isEvent(t) || (t.priority === 3 && !t.routineId));

/**
 * Everything that should have been sent between `now - lookbackMs` and `now`:
 *  - reminders before each timed item (different defaults for tasks, routine slots and appointments)
 *  - constant reminders from the start, every few minutes, until tapped
 *  - "Did you do it?" when a flexible task ends (routine slots are asked once, no follow-ups)
 *  - countdown alerts at 9am, a set number of days before
 */
export function dueNotifications(state: AppState, now: number, lookbackMs = 3 * 60000): DueNotification[] {
  const settings = { ...DEFAULT_SETTINGS, ...state.settings };
  const tz = settings.timeZone;
  const out: DueNotification[] = [];
  const inWindow = (at: number) => at <= now && at > now - lookbackMs;

  for (const t of state.tasks) {
    if (t.status !== "todo") continue;

    if (t.countdown && t.day) {
      for (const d of settings.countdownAlerts) {
        const at = localToUtc(addDays(t.day, -d), "09:00", tz);
        if (!inWindow(at)) continue;
        out.push({
          key: `${t.id}:countdown${d}:${t.day}`,
          title: d === 0 ? `Today: ${t.title}` : d === 1 ? `Tomorrow: ${t.title}` : `${d} days to ${t.title}`,
          body: t.time ? `${fmtTime(t.time)}` : "Countdown",
          url: "/",
          tag: `${t.id}:countdown`,
        });
      }
    }

    if (!t.day || !t.time) continue;
    const start = localToUtc(t.day, t.time, tz);
    const end = start + t.duration * 60000;
    const list = state.lists.find((l) => l.id === t.listId);
    const when = `${fmtTime(t.time)} to ${fmtTime(addMinutes(t.time, t.duration))}${list ? ` · ${list.name}` : ""}`;
    const event = isEvent(t);
    const nagging = nags(t) && !t.ackAt;
    const offsets = t.reminders ?? (t.routineId ? settings.routineReminders : event ? settings.eventReminders : settings.reminders);

    for (const m of offsets) {
      if (m === 0 && nagging) continue; // the first constant reminder covers "starts now"
      const at = start - m * 60000;
      if (!inWindow(at)) continue;
      const title =
        m === 0
          ? `${t.title} starts now`
          : m >= 1440
            ? `${t.title} ${m === 1440 ? "tomorrow" : `in ${minutesLabel(m)}`} at ${fmtTime(t.time)}`
            : event && m <= 30
              ? `${t.title} in ${minutesLabel(m)}. Time to get ready.`
              : `${t.title} in ${minutesLabel(m)}`;
      out.push({ key: `${t.id}:before${m}:${start}`, title, body: when, url: "/", tag: t.id });
    }

    if (nagging) {
      for (let k = 0; k < settings.nagTimes; k++) {
        const at = start + k * settings.nagEvery * 60000;
        if (!inWindow(at)) continue;
        out.push({
          key: `${t.id}:nag${k}:${start}`,
          title: k === 0 ? `${t.title} now` : `Still on: ${t.title}`,
          body: `${when}. Tap to say you've got it.`,
          url: `/?ack=${encodeURIComponent(t.id)}`,
          tag: t.id,
        });
      }
    }

    if (t.kind === "flexible" && settings.askAfter) {
      const followUps = t.routineId ? 0 : settings.followUps;
      for (let n = 0; n <= followUps; n++) {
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
