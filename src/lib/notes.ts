"use client";

import { useEffect, useSyncExternalStore } from "react";
import { mergeNotes, type Note, type NoteImage } from "./notesCore";
import { API, api, cloudEnabled, fileUrl, savedToken } from "./api";
import { useSync } from "./sync";

export * from "./notesCore";

/**
 * Notes live in their own table on the planner API, one row each (see cloud/schema.sql), not in the planner document.
 * This device keeps a copy of every note so they show at once and work offline. A new or changed note is saved
 * here first and marked "to upload"; uploads retry until they work, so nothing written is lost.
 * Each device only pulls notes changed since its last pull.
 */

const KEY = "planner:notes:v1";

export type NotesStatus = "local" | "loading" | "ready" | "offline";

interface Saved {
  user: string | null;
  notes: Note[];
  pending: string[];
  /** The newest server updated_at seen: the next pull asks for anything after it. */
  pulledAt: string | null;
  /** Which backend pulledAt belongs to. A copy from before the Cloudflare move uploads all its notes once. */
  backend?: string;
}

interface NotesState {
  status: NotesStatus;
  /** Every note that isn't deleted, newest first. */
  notes: Note[];
  /** How many are written here but not uploaded yet. */
  waiting: number;
}

let saved: Saved = { user: null, notes: [], pending: [], pulledAt: null };
let state: NotesState = { status: cloudEnabled ? "loading" : "local", notes: [], waiting: 0 };
const listeners = new Set<() => void>();
let loaded = false;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) saved = { ...saved, ...(JSON.parse(raw) as Saved) };
  } catch {
    // a broken copy is ignored; the server has everything that was uploaded
  }
  publish();
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Storage full: the notes still upload, only the offline copy misses out.
  }
}

function publish(patch: Partial<NotesState> = {}) {
  const live = saved.notes.filter((n) => !n.deleted_at).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  state = { ...state, ...patch, notes: live, waiting: saved.pending.length };
  listeners.forEach((l) => l());
}

let userId: string | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;
let busy: Promise<void> | null = null;
let again = false;

/** Pull what changed, then upload what's waiting. One run at a time; a call during a run queues one more. */
async function syncNotes(): Promise<void> {
  if (!cloudEnabled || !userId) return;
  if (busy) {
    again = true;
    return busy;
  }
  busy = (async () => {
    do {
      again = false;
      try {
        await pull();
        await push();
        retries = 0;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        publish({ status: "ready" });
      } catch {
        publish({ status: "offline" });
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void syncNotes(), Math.min(60000, 5000 * 2 ** retries++));
      }
    } while (again);
  })();
  try {
    await busy;
  } finally {
    busy = null;
  }
}

async function pull() {
  for (;;) {
    const rows = await api<Note[]>(`/notes${saved.pulledAt ? `?since=${encodeURIComponent(saved.pulledAt)}` : ""}`);
    if (!rows.length) return;
    saved = { ...saved, notes: mergeNotes(saved.notes, rows, new Set(saved.pending)), pulledAt: rows[rows.length - 1].updated_at };
    persist();
    publish();
    if (rows.length < 500) return;
  }
}

async function push() {
  for (const id of [...saved.pending]) {
    const note = saved.notes.find((n) => n.id === id);
    if (!note) {
      saved = { ...saved, pending: saved.pending.filter((x) => x !== id) };
      continue;
    }
    const images = await uploadImages(note);
    const { updated_at: _skip, ...row } = { ...note, images };
    void _skip;
    const data = await api<{ updated_at: string }>("/notes", { method: "POST", body: JSON.stringify(row) });
    // The server's copy is now the same as this one (with the server's time on it).
    const done = { ...note, images, updated_at: (data as { updated_at: string }).updated_at };
    saved = { ...saved, notes: saved.notes.map((n) => (n.id === id ? done : n)), pending: saved.pending.filter((x) => x !== id) };
    persist();
    publish();
  }
}

/** Pictures picked on this device wait here as data until they're in storage. */
async function uploadImages(note: Note): Promise<NoteImage[]> {
  const out: NoteImage[] = [];
  for (let i = 0; i < note.images.length; i++) {
    const img = note.images[i];
    if (img.path || !img.local) {
      out.push({ path: img.path, w: img.w, h: img.h });
      continue;
    }
    const path = `${userId}/${note.id}/${i}-${Date.now()}.jpg`;
    const blob = await (await fetch(img.local)).blob();
    await api(`/files/${path}`, { method: "PUT", body: blob, headers: { "content-type": "image/jpeg" } });
    out.push({ path, w: img.w, h: img.h });
  }
  return out;
}

function schedule() {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void syncNotes(), 400);
}

const onWake = () => {
  if (document.visibilityState === "visible") void syncNotes();
};

function start(id: string) {
  if (userId === id || !cloudEnabled) return;
  stop();
  load();
  if (saved.backend !== API) {
    // First run on the Cloudflare API: this copy's notes were on Supabase, so upload every one of them once
    // (the server keeps them by id) and pull from the start.
    const all = saved.notes.map((n) => n.id);
    saved = { ...saved, user: id, pending: [...new Set([...saved.pending, ...all])], pulledAt: null, backend: API };
  } else if (saved.user && saved.user !== id) {
    // Someone else signing in on this device starts from nothing.
    saved = { user: id, notes: [], pending: [], pulledAt: null, backend: API };
  }
  saved = { ...saved, user: id };
  persist();
  userId = id;
  // Other devices' notes arrive within a minute while the app is on screen (a few bytes when nothing changed).
  tickTimer = setInterval(() => document.visibilityState === "visible" && void syncNotes(), 60000);
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  window.addEventListener("online", onWake);
  void syncNotes();
}

function stop() {
  userId = null;
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  document.removeEventListener("visibilitychange", onWake);
  window.removeEventListener("focus", onWake);
  window.removeEventListener("online", onWake);
}

/** Every note, newest first, kept current while the app is open. */
export function useNotes(): NotesState {
  const id = useSync().session?.user.id ?? null;
  useEffect(() => {
    load();
    if (id) start(id);
    else if (userId) stop();
  }, [id]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });

export type NoteDraft = Partial<Omit<Note, "id" | "created_at" | "updated_at" | "deleted_at">> & Pick<Note, "body">;

/** Write a new note. It shows straight away and uploads in the background. */
export function addNote(draft: NoteDraft): Note {
  load();
  const now = new Date().toISOString();
  const note: Note = {
    id: uuid(),
    space_id: null,
    section_id: null,
    project_id: null,
    part_id: null,
    task_id: null,
    author: "me",
    kind: "note",
    title: null,
    tidy: null,
    feeling: null,
    day: null,
    images: [],
    ...draft,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  saved = { ...saved, notes: [...saved.notes, note], pending: [...saved.pending, note.id] };
  persist();
  publish();
  schedule();
  return note;
}

/** Change a note. Your words can be edited by you; an agent only ever fills `tidy`. */
export function updateNote(id: string, patch: Partial<Note>) {
  load();
  saved = {
    ...saved,
    notes: saved.notes.map((n) => (n.id === id ? { ...n, ...patch, updated_at: new Date().toISOString() } : n)),
    pending: saved.pending.includes(id) ? saved.pending : [...saved.pending, id],
  };
  persist();
  publish();
  schedule();
}

/** Delete a note. It's kept as a mark, so the other devices drop it too. */
export function deleteNote(id: string) {
  updateNote(id, { deleted_at: new Date().toISOString() });
}

/** A picture, shrunk to at most 1600px wide or tall, ready to go on a note. */
export async function pictureFromFile(file: File): Promise<NoteImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file isn't a picture this browser can open."));
      el.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return { path: "", w, h, local: canvas.toDataURL("image/jpeg", 0.82) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A link to show a note's picture: the local copy until it's uploaded, then a private link with this device's token. */
export function usePicture(img: NoteImage): string | null {
  if (img.local) return img.local;
  if (!img.path || !savedToken()) return null;
  return fileUrl(img.path);
}
