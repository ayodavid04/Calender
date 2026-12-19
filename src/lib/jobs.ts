"use client";

/**
 * The Jobs page's data: jobs, agencies and the search rules, from the planner API (cloud/src/index.ts, /jobs).
 * They come from the Job tracker on the laptop. Taps go up at once, and the laptop writes them into the tracker the
 * next time it syncs.
 *
 * A copy stays on this device, so the page shows straight away and taps work with no signal. A pull asks only for
 * rows changed since the last one: when the page opens, when the app gets focus with it open (at most every 2
 * minutes), and after a tap. Nothing pulls in the background.
 */

import { useEffect, useSyncExternalStore } from "react";
import { api, cloudEnabled, savedToken } from "./api";
import type { Agency, AgencyData, BoardData, Job, JobData, JobRow, JobStatus } from "./jobsCore";

/** A tap: what the job or agency looks like now. `data` only for a job typed in here. */
export interface Change {
  kind: "job" | "agency";
  id: string;
  status: string;
  on: string | null;
  iv: string | null;
  gone?: boolean;
  data?: JobData;
}

interface Cache {
  at: string | null;
  rows: Record<string, JobRow>;
  /** Taps that haven't reached the API yet, newest per job. */
  outbox: Record<string, Change>;
}

export interface JobsSnapshot {
  jobs: Job[];
  agencies: Agency[];
  board: BoardData | null;
  status: "loading" | "ready" | "offline";
  /** Taps the laptop hasn't put in the tracker yet. */
  waiting: number;
}

const KEY = "planner:jobs:v1";
const QUIET_MS = 120000;
const SERVER: JobsSnapshot = { jobs: [], agencies: [], board: null, status: "loading", waiting: 0 };
const keyOf = (r: { kind: string; id: string }) => `${r.kind}|${r.id}`;

let cache: Cache | null = null;
let status: JobsSnapshot["status"] = cloudEnabled ? "loading" : "ready";
let snapshot: JobsSnapshot | null = null;
const listeners = new Set<() => void>();

function load(): Cache {
  const empty: Cache = { at: null, rows: {}, outbox: {} };
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...empty, ...(JSON.parse(raw) as Cache) } : empty;
  } catch {
    return empty;
  }
}

/** Another tab may have written since, so every change starts from what's saved. */
function update(fn: (c: Cache) => Cache) {
  cache = fn(load());
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // storage full: the page still works for this visit
  }
  emit();
}

function emit() {
  snapshot = null;
  listeners.forEach((l) => l());
}

function getSnapshot(): JobsSnapshot {
  if (snapshot) return snapshot;
  const c = (cache ??= load());
  // What's waiting to be sent sits on top of what the API last said.
  const rows: Record<string, JobRow> = { ...c.rows };
  for (const [k, p] of Object.entries(c.outbox)) {
    const had = rows[k];
    if (had || p.data) rows[k] = { kind: p.kind, id: p.id, status: p.status, on: p.on, iv: p.iv, gone: !!p.gone, saved: false, data: had?.data ?? p.data! };
  }
  const live = Object.values(rows).filter((r) => !r.gone);
  return (snapshot = {
    jobs: live.filter((r) => r.kind === "job").map((r) => ({ ...(r.data as JobData), id: r.id, status: r.status as JobStatus, on: r.on, iv: r.iv })),
    agencies: live.filter((r) => r.kind === "agency").map((r) => ({ ...(r.data as AgencyData), id: r.id, status: r.status as Agency["status"], on: r.on })),
    board: (live.find((r) => r.kind === "board")?.data as BoardData | undefined) ?? null,
    status,
    waiting: Object.values(rows).filter((r) => !r.saved).length,
  });
}

let running: Promise<void> | null = null;
let again = false;
let lastPull = 0;

/** Sends the taps, then pulls what changed. One at a time; a tap during a run starts another after it. */
function refresh(): Promise<void> {
  if (!cloudEnabled || !savedToken()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    lastPull = Date.now();
    try {
      const sending = load().outbox;
      if (Object.keys(sending).length) await api("/jobs", { method: "POST", body: JSON.stringify({ changes: Object.values(sending) }) });
      const at = load().at;
      const r = await api<{ at: string | null; rows: JobRow[] }>(`/jobs${at ? `?since=${encodeURIComponent(at)}` : ""}`);
      status = "ready";
      update((c) => {
        const rows = { ...c.rows };
        for (const row of r.rows) rows[keyOf(row)] = row;
        // Tapped again while it was being sent: that newer tap still has to go.
        const outbox = Object.fromEntries(Object.entries(c.outbox).filter(([k, p]) => JSON.stringify(sending[k]) !== JSON.stringify(p)));
        return { at: r.at ?? c.at, rows, outbox };
      });
    } catch {
      status = "offline";
      again = false;
      emit();
    }
  })().finally(() => {
    running = null;
    if (again) {
      again = false;
      void refresh();
    }
  });
  return running;
}

/** Saves taps here and sends them. */
export function changeJobs(changes: Change[]) {
  if (!changes.length) return;
  update((c) => ({ ...c, outbox: { ...c.outbox, ...Object.fromEntries(changes.map((p) => [keyOf(p), p])) } }));
  void refresh();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useJobs(): JobsSnapshot {
  const snap = useSyncExternalStore(subscribe, getSnapshot, () => SERVER);
  useEffect(() => {
    void refresh();
    const onFocus = () => document.visibilityState === "visible" && Date.now() - lastPull > QUIET_MS && void refresh();
    const onOnline = () => void refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);
  return snap;
}
