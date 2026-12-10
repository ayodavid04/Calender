"use client";

/**
 * Travinyx sales data: leads, the call log and the laptop's board, from the planner API (cloud/src/index.ts, /sales).
 * One copy shared by the sidebar count, the Home card and the Travinyx dashboard, kept on this device so they show
 * straight away and calls can be logged offline.
 *
 * What it costs: a pull asks only for rows changed since the last one (a few dozen bytes when nothing changed).
 * It pulls when something that shows it first appears and when the app gets focus (at most every 2 minutes),
 * and every 2 minutes only while the dashboard itself is open. Nothing pulls in the background.
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api, cloudEnabled, SignedOut } from "./api";
import { stageAfter, type Board, type Lead, type LogEntry, type Stage } from "./salesCore";

interface Cache {
  at: string | null;
  leads: Record<string, Lead>;
  log: LogEntry[];
  board: Board | null;
  /** Changes made here that haven't reached the API yet. */
  outbox: Pending[];
}

type Pending =
  | { type: "log"; entry: LogEntry }
  | { type: "lead"; id: string; patch: { stage?: Stage; tps?: "clear" | "listed" | null } };

const KEY = "planner:sales";
const empty: Cache = { at: null, leads: {}, log: [], board: null, outbox: [] };
const QUIET_MS = 120000;

function load(): Cache {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...empty, ...(JSON.parse(raw) as Cache) } : empty;
  } catch {
    return empty;
  }
}

function save(c: Cache) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // storage full: the page still works for this visit
  }
}

export type SalesStatus = "loading" | "ready" | "offline" | "local";

export interface SalesSnapshot {
  leads: Lead[];
  log: LogEntry[];
  board: Board | null;
  status: SalesStatus;
  /** Calls and checks logged here that haven't reached the API yet. */
  waiting: number;
}

/* ---------- the one shared copy ---------- */

let cache: Cache | null = null;
let status: SalesStatus = cloudEnabled ? "loading" : "local";
let snapshot: SalesSnapshot | null = null;
const listeners = new Set<() => void>();

const current = () => (cache ??= load());

function emit() {
  snapshot = null;
  listeners.forEach((l) => l());
}

function getSnapshot(): SalesSnapshot {
  if (!snapshot) {
    const c = current();
    snapshot = { leads: Object.values(c.leads), log: c.log, board: c.board, status, waiting: c.outbox.length };
  }
  return snapshot;
}

const SERVER: SalesSnapshot = { leads: [], log: [], board: null, status: "loading", waiting: 0 };

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The copy on this device is the truth: every change reads it, saves it, then shows it. */
function update(fn: (c: Cache) => Cache) {
  cache = fn(load());
  save(cache);
  emit();
}

interface Pulled {
  at: string | null;
  leads: Lead[];
  board: Board | null;
  log: LogEntry[];
}

async function send(p: Pending) {
  if (p.type === "log") await api("/sales/log", { method: "POST", body: JSON.stringify(p.entry) });
  else await api(`/sales/lead/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify(p.patch) });
}

const pendingKey = (p: Pending) => (p.type === "log" ? p.entry.id : `${p.id}:${JSON.stringify(p.patch)}`);

let pulling: Promise<void> | null = null;
let lastPull = 0;

/** Sends what's waiting, then pulls what changed. One at a time. */
function refresh(): Promise<void> {
  if (!cloudEnabled) return Promise.resolve();
  pulling ??= (async () => {
    lastPull = Date.now();
    const c = load();
    try {
      // Send what's waiting first, so the pull already includes it.
      const left: Pending[] = [];
      for (const p of c.outbox) {
        try {
          await send(p);
        } catch (e) {
          if (e instanceof SignedOut) throw e;
          left.push(p);
        }
      }
      const r = await api<Pulled>(`/sales${c.at ? `?since=${encodeURIComponent(c.at)}` : ""}`);
      update((now) => {
        const leads = { ...now.leads };
        for (const l of r.leads) leads[l.id] = l;
        const seen = new Set(now.log.map((e) => e.id));
        const log = [...now.log, ...r.log.filter((e) => !seen.has(e.id))];
        const sent = new Set(c.outbox.filter((p) => !left.includes(p)).map(pendingKey));
        const outbox = now.outbox.filter((p) => !sent.has(pendingKey(p)));
        return { at: r.at ?? now.at, leads, log, board: r.board ?? now.board, outbox };
      });
      status = "ready";
    } catch {
      status = "offline";
    }
    emit();
  })().finally(() => {
    pulling = null;
  });
  return pulling;
}

/* ---------- when to pull ---------- */

let users = 0;
let live = 0;
let timer: ReturnType<typeof setInterval> | null = null;

const onFocus = () => {
  if (Date.now() - lastPull > QUIET_MS) void refresh();
};

function attach(isLive: boolean) {
  users++;
  if (isLive) live++;
  if (users === 1) window.addEventListener("focus", onFocus);
  if (live && !timer) timer = setInterval(() => void refresh(), QUIET_MS);
  // The dashboard pulls as it opens; the sidebar and Home card only if the last pull is a while ago.
  if (isLive || Date.now() - lastPull > QUIET_MS) void refresh();
  return () => {
    users--;
    if (isLive) live--;
    if (!live && timer) {
      clearInterval(timer);
      timer = null;
    }
    if (!users) window.removeEventListener("focus", onFocus);
  };
}

function queue(p: Pending, apply: (c: Cache) => Cache) {
  update((c) => ({ ...apply(c), outbox: [...c.outbox, p] }));
  void refresh();
}

/* ---------- the hook ---------- */

/** `live`: the dashboard itself, which keeps the copy fresh while it's open. */
export function useSales(opts: { live?: boolean } = {}) {
  const snap = useSyncExternalStore(subscribe, getSnapshot, () => SERVER);
  const isLive = !!opts.live;
  useEffect(() => attach(isLive), [isLive]);

  /** Log a call or a follow-up email. Moves the lead on the same way the API does. */
  const logIt = useCallback((leadId: string, outcome: string, o: { note?: string; nextDate?: string | null; channel?: "call" | "email" } = {}) => {
    const entry: LogEntry = {
      id: crypto.randomUUID(),
      lead_id: leadId,
      channel: o.channel ?? "call",
      outcome,
      note: o.note?.trim() || null,
      next_date: o.nextDate ?? null,
      created_at: new Date().toISOString(),
    };
    queue({ type: "log", entry }, (c) => {
      const l = c.leads[leadId];
      return { ...c, log: [...c.log, entry], leads: l ? { ...c.leads, [leadId]: { ...l, stage: stageAfter(l.stage, outcome) } } : c.leads };
    });
  }, []);

  const setStage = useCallback(
    (leadId: string, stage: Stage) =>
      queue({ type: "lead", id: leadId, patch: { stage } }, (c) => {
        const l = c.leads[leadId];
        return l ? { ...c, leads: { ...c.leads, [leadId]: { ...l, stage } } } : c;
      }),
    [],
  );

  const setTps = useCallback(
    (leadId: string, tps: "clear" | "listed" | null) =>
      queue({ type: "lead", id: leadId, patch: { tps } }, (c) => {
        const l = c.leads[leadId];
        return l ? { ...c, leads: { ...c.leads, [leadId]: { ...l, tps, tps_at: tps ? new Date().toISOString().slice(0, 10) : null } } } : c;
      }),
    [],
  );

  return { ...snap, logIt, setStage, setTps, refresh };
}
