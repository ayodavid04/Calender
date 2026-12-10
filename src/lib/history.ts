"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api, cloudEnabled, savedToken } from "./api";
import type { HistoryEvent } from "./historyCore";

/**
 * Where History lines are kept on this device, and how they reach the cloud.
 *
 * Every line is saved here first, then sent in small batches to the API's `history` table (about 150 bytes a line).
 * Opening a task fetches only that task's lines from the cloud, so other devices' changes show too.
 * Nothing ever downloads all of History, and History is never part of the planner sync.
 */

const KEY = "planner:history:v1";
/** Lines kept on this device (sent ones are dropped oldest first past this). */
const KEEP = 3000;
const BATCH = 200;

interface Saved {
  events: HistoryEvent[];
  unsent: string[];
}

let saved: Saved | null = null;
/** Lines fetched from the cloud, by task. */
const fetched = new Map<string, HistoryEvent[]>();
let version = 0;
const listeners = new Set<() => void>();

function load(): Saved {
  if (saved) return saved;
  try {
    const raw = localStorage.getItem(KEY);
    saved = raw ? (JSON.parse(raw) as Saved) : { events: [], unsent: [] };
  } catch {
    saved = { events: [], unsent: [] };
  }
  return saved;
}

function persist() {
  const s = load();
  if (s.events.length > KEEP) {
    const unsent = new Set(s.unsent);
    const drop = s.events.length - KEEP;
    let dropped = 0;
    s.events = s.events.filter((e) => (dropped < drop && !unsent.has(e.id) ? (dropped++, false) : true));
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage full: the lines still go up from memory
  }
  version++;
  listeners.forEach((l) => l());
}

let sendTimer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

/** Saves lines on this device and sends them up a few seconds later. */
export function recordHistory(events: HistoryEvent[]) {
  if (!events.length) return;
  const s = load();
  s.events.push(...events);
  if (cloudEnabled) s.unsent.push(...events.map((e) => e.id));
  persist();
  scheduleSend();
}

function scheduleSend(delay = 3000) {
  if (!cloudEnabled) return;
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => void flushHistory(), delay);
}

/** Sends lines not yet in the cloud. Safe to call any time; does nothing signed out or offline. */
export async function flushHistory(): Promise<void> {
  if (!cloudEnabled || sending || !savedToken()) return;
  const s = load();
  if (!s.unsent.length) return;
  sending = true;
  try {
    while (s.unsent.length) {
      const ids = new Set(s.unsent.slice(0, BATCH));
      const batch = s.events.filter((e) => ids.has(e.id));
      if (batch.length) await api("/history", { method: "POST", body: JSON.stringify({ events: batch }) });
      s.unsent = s.unsent.filter((id) => !ids.has(id));
      persist();
    }
  } catch {
    scheduleSend(60000);
  } finally {
    sending = false;
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** This task's History lines: the ones on this device plus the cloud's (fetched once each time it opens). */
export function useTaskHistory(taskId: string | undefined): HistoryEvent[] {
  const v = useSyncExternalStore(subscribe, () => version, () => 0);
  useEffect(() => {
    if (!taskId || !cloudEnabled || !savedToken()) return;
    let live = true;
    api<HistoryEvent[]>(`/history?task=${encodeURIComponent(taskId)}`)
      .then((rows) => {
        if (!live) return;
        fetched.set(taskId, rows);
        version++;
        listeners.forEach((l) => l());
      })
      .catch(() => {
        // offline: show what this device has
      });
    return () => {
      live = false;
    };
  }, [taskId]);
  if (!taskId) return [];
  void v;
  const mine = typeof window === "undefined" ? [] : load().events.filter((e) => e.taskId === taskId);
  const seen = new Set(mine.map((e) => e.id));
  return [...mine, ...(fetched.get(taskId) ?? []).filter((e) => !seen.has(e.id))];
}
