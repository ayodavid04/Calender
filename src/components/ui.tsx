"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { Task } from "@/lib/types";

export type Draft = Partial<Task>;

export interface UI {
  openNew: (draft?: Draft) => void;
  openEdit: (id: string) => void;
  openList: (id?: string) => void;
  openFolder: (id?: string) => void;
  openQuickAdd: (defaults?: Draft) => void;
  openSettings: () => void;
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
  "#4f46e5", "#1c7ed6", "#0c8599", "#2f9e44", "#66a80f",
  "#f08c00", "#e8590c", "#e03131", "#c2255c", "#9c36b5", "#868e96",
];

export const INBOX_COLOR = "#868e96";

export const PRIORITY_COLORS: Record<number, string> = {
  0: "var(--muted)",
  1: "#1c7ed6",
  2: "#f08c00",
  3: "#e03131",
};

export const PRIORITY_NAMES = ["None", "Low", "Medium", "High"] as const;
