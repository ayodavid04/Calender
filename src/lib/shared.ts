"use client";

/**
 * The notes behind the Claude + Codex page (GET /shared in cloud/src/index.ts). About 10 KB in all, kept on this
 * device so the page shows straight away. Asked for when the page opens and when the app gets focus with it open,
 * at most once a minute. Nothing pulls in the background.
 */

import { useEffect, useSyncExternalStore } from "react";
import { api, cloudEnabled, savedToken } from "./api";
import type { SharedFile } from "./sharedCore";

const KEY = "planner:shared:v1";
const QUIET_MS = 60000;

export interface SharedSnapshot {
  files: SharedFile[];
  status: "loading" | "ready" | "offline";
}

const SERVER: SharedSnapshot = { files: [], status: "loading" };
let snapshot: SharedSnapshot | null = null;
let lastPull = 0;
const listeners = new Set<() => void>();

function current(): SharedSnapshot {
  if (snapshot) return snapshot;
  let files: SharedFile[] = [];
  try {
    files = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SharedFile[];
  } catch {
    // nothing saved yet
  }
  return (snapshot = { files, status: cloudEnabled ? "loading" : "ready" });
}

function set(next: SharedSnapshot) {
  snapshot = next;
  listeners.forEach((l) => l());
}

async function pull() {
  if (!cloudEnabled || !savedToken() || Date.now() - lastPull < QUIET_MS) return;
  lastPull = Date.now();
  try {
    const files = await api<SharedFile[]>("/shared");
    try {
      localStorage.setItem(KEY, JSON.stringify(files));
    } catch {
      // storage full: it still shows for this visit
    }
    set({ files, status: "ready" });
  } catch {
    lastPull = 0;
    set({ files: current().files, status: "offline" });
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useShared(): SharedSnapshot {
  const snap = useSyncExternalStore(subscribe, current, () => SERVER);
  useEffect(() => {
    void pull();
    const again = () => document.visibilityState === "visible" && void pull();
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);
  return snap;
}
