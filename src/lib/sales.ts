"use client";

/**
 * Travinyx sales data for the Sales page: leads, the call log and the laptop's board, from the planner API
 * (cloud/src/index.ts, /sales). Only fetched while the Sales page is open, and only rows changed since the
 * last pull. A copy is kept on this device so the page opens straight away and calls can be logged offline.
 */

import { useCallback, useEffect, useState } from "react";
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

export type SalesStatus = "loading" | "ready" | "offline" | "local";

export function useSales() {
  // Read in the initializer, like usePref: this screen only renders in the browser.
  const [cache, setCache] = useState<Cache>(() => (typeof window === "undefined" ? empty : load()));
  const [status, setStatus] = useState<SalesStatus>(cloudEnabled ? "loading" : "local");

  // The copy on this device is the truth: every change reads it, saves it, then shows it.
  const update = useCallback((fn: (c: Cache) => Cache) => {
    const next = fn(load());
    save(next);
    setCache(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!cloudEnabled) return;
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
        const sentIds = new Set(c.outbox.filter((p) => !left.includes(p)).map((p) => (p.type === "log" ? p.entry.id : `${p.id}:${JSON.stringify(p.patch)}`)));
        const outbox = now.outbox.filter((p) => !sentIds.has(p.type === "log" ? p.entry.id : `${p.id}:${JSON.stringify(p.patch)}`));
        return { at: r.at ?? now.at, leads, log, board: r.board ?? now.board, outbox };
      });
      setStatus("ready");
    } catch {
      setStatus("offline");
    }
  }, [update]);

  useEffect(() => {
    // First pull straight after the page shows, then on focus and every 2 minutes while it's open.
    const first = setTimeout(() => void refresh(), 0);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    const id = setInterval(() => void refresh(), 120000);
    return () => {
      clearTimeout(first);
      window.removeEventListener("focus", onFocus);
      clearInterval(id);
    };
  }, [refresh]);

  const queue = useCallback(
    (p: Pending, apply: (c: Cache) => Cache) => {
      update((c) => ({ ...apply(c), outbox: [...c.outbox, p] }));
      void refresh();
    },
    [update, refresh],
  );

  /** Log a call or a follow-up email. Moves the lead on the same way the API does. */
  const logIt = useCallback(
    (leadId: string, outcome: string, opts: { note?: string; nextDate?: string | null; channel?: "call" | "email" } = {}) => {
      const entry: LogEntry = {
        id: crypto.randomUUID(),
        lead_id: leadId,
        channel: opts.channel ?? "call",
        outcome,
        note: opts.note?.trim() || null,
        next_date: opts.nextDate ?? null,
        created_at: new Date().toISOString(),
      };
      queue({ type: "log", entry }, (c) => {
        const l = c.leads[leadId];
        return { ...c, log: [...c.log, entry], leads: l ? { ...c.leads, [leadId]: { ...l, stage: stageAfter(l.stage, outcome) } } : c.leads };
      });
    },
    [queue],
  );

  const setStage = useCallback(
    (leadId: string, stage: Stage) =>
      queue({ type: "lead", id: leadId, patch: { stage } }, (c) => {
        const l = c.leads[leadId];
        return l ? { ...c, leads: { ...c.leads, [leadId]: { ...l, stage } } } : c;
      }),
    [queue],
  );

  const setTps = useCallback(
    (leadId: string, tps: "clear" | "listed" | null) =>
      queue({ type: "lead", id: leadId, patch: { tps } }, (c) => {
        const l = c.leads[leadId];
        return l ? { ...c, leads: { ...c.leads, [leadId]: { ...l, tps, tps_at: tps ? new Date().toISOString().slice(0, 10) : null } } } : c;
      }),
    [queue],
  );

  return { leads: Object.values(cache.leads), log: cache.log, board: cache.board, status, waiting: cache.outbox.length, logIt, setStage, setTps, refresh };
}
