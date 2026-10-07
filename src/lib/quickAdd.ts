import * as chrono from "chrono-node";
import { hm, ymd } from "./dates";
import type { Kind, List, Priority } from "./types";

export interface Parsed {
  title: string;
  day: string | null;
  time: string | null;
  duration: number | null;
  deadline: string | null;
  tags: string[];
  priority: Priority | null;
  listId: string | null;
  kind: Kind | null;
}

const PRIORITIES: Record<string, Priority> = {
  high: 3, hi: 3, h: 3, "3": 3,
  medium: 2, med: 2, m: 2, "2": 2,
  low: 1, lo: 1, l: 1, "1": 1,
  none: 0, "0": 0,
};

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Turns "Call Kaycey tomorrow 3pm for 1h #calls !high ~travinyx" into task fields.
 *   #tag        tag
 *   !high/!med/!low   priority
 *   ~list       list (matches the start of a list name)
 *   @fixed      fixed appointment (the app will never move it)
 *   2h, 90m, for 1h30   duration
 *   by Friday   deadline
 *   tomorrow 3pm, next mon, 12 Oct   date and time
 */
export function parseQuickAdd(input: string, lists: List[], now = new Date()): Parsed {
  // Padded with spaces so every token has whitespace on both sides.
  let text = ` ${input} `;

  const tags: string[] = [];
  text = text.replace(/(\s)#([\p{L}\p{N}_-]+)(?=\s)/gu, (_, sp: string, tag: string) => {
    if (!tags.includes(tag.toLowerCase())) tags.push(tag.toLowerCase());
    return sp;
  });

  let priority: Priority | null = null;
  text = text.replace(/(\s)!([a-z0-9]+)(?=\s)/gi, (m, sp: string, p: string) => {
    const value = PRIORITIES[p.toLowerCase()];
    if (value === undefined) return m;
    priority = value;
    return sp;
  });

  let kind: Kind | null = null;
  text = text.replace(/(\s)@fixed(?=\s)/gi, (_, sp: string) => {
    kind = "fixed";
    return sp;
  });

  let listId: string | null = null;
  text = text.replace(/(\s)~([\p{L}\p{N}_-]+)(?=\s)/gu, (m, sp: string, name: string) => {
    const n = norm(name);
    const list = lists.find((l) => norm(l.name) === n) ?? lists.find((l) => norm(l.name).startsWith(n));
    if (!list) return m;
    listId = list.id;
    return sp;
  });

  let duration: number | null = null;
  text = text.replace(
    /(\s)(?:for\s+)?(\d+(?:\.\d+)?)\s?(?:h|hr|hrs|hour|hours)(?:\s?(\d{1,2})\s?(?:m|min|mins|minutes)?)?(?=\s)/i,
    (_, sp: string, h: string, m?: string) => {
      duration = Math.round(parseFloat(h) * 60) + (m ? parseInt(m, 10) : 0);
      return sp;
    },
  );
  if (duration === null) {
    text = text.replace(/(\s)(?:for\s+)?(\d+)\s?(?:m|min|mins|minute|minutes)(?=\s)/i, (_, sp: string, m: string) => {
      duration = parseInt(m, 10);
      return sp;
    });
  }

  const ref = { instant: now, timezone: undefined };
  const opts = { forwardDate: true };

  let deadline: string | null = null;
  const by = /(\s)(by|due|before|deadline)\s+/i.exec(text);
  if (by) {
    const after = text.slice(by.index + by[0].length);
    const [hit] = chrono.en.GB.parse(after, ref, opts);
    if (hit && hit.index === 0) {
      deadline = ymd(hit.start.date());
      text = text.slice(0, by.index) + by[1] + after.slice(hit.text.length);
    }
  }

  let day: string | null = null;
  let time: string | null = null;
  const [when] = chrono.en.GB.parse(text, ref, opts);
  if (when) {
    const start = when.start.date();
    day = ymd(start);
    if (when.start.isCertain("hour")) {
      time = hm(start);
      if (when.end && when.end.isCertain("hour") && duration === null) {
        const mins = Math.round((when.end.date().getTime() - start.getTime()) / 60000);
        if (mins > 0) duration = mins;
      }
    }
    text = text.slice(0, when.index) + " " + text.slice(when.index + when.text.length);
  }

  const title = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+(at|on|by|for|from)$/i, "");

  return { title, day, time, duration, deadline, tags, priority, listId, kind };
}
