"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { Task } from "@/lib/types";
import type { Place } from "./Sidebar";

export type Draft = Partial<Task>;

export interface UI {
  openNew: (draft?: Draft) => void;
  openEdit: (id: string) => void;
  openList: (id?: string) => void;
  openFolder: (id?: string) => void;
  openQuickAdd: (defaults?: Draft) => void;
  openSettings: () => void;
  openRoutine: (id?: string) => void;
  /** New event: a fixed appointment. */
  openEvent: (draft?: Draft) => void;
  openClient: (id?: string) => void;
  /** Edit a project, or start one (for a client, when given). */
  openProject: (id?: string, clientId?: string) => void;
  /** Go to a screen, e.g. a client's page. */
  go: (place: Place) => void;
}

export const UIContext = createContext<UI | null>(null);

export function useUI(): UI {
  const ui = useContext(UIContext);
  if (!ui) throw new Error("useUI outside UIContext");
  return ui;
}

/** A UI preference kept in this browser (last tab, calendar view...). */
export function usePref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`planner:pref:${key}`);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  });
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(`planner:pref:${key}`, JSON.stringify(v));
    } catch {
      // ignore
    }
  };
  return [value, set];
}

/** The current time, refreshed every minute, so "missed" buttons appear without a reload. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export const LIST_COLORS = [
  "#2f5bd8", "#3a8fb7", "#2f8f7a", "#4f9a55", "#9a9a2f",
  "#c98219", "#c4622d", "#c8442f", "#b8476e", "#8a5cc2", "#8a847b",
];

export const INBOX_COLOR = "#8a847b";

export const PRIORITY_COLORS: Record<number, string> = {
  0: "var(--muted)",
  1: "#3a76d6",
  2: "#d98a1c",
  3: "#d4483a",
};

export const PRIORITY_NAMES = ["None", "Low", "Medium", "High"] as const;
