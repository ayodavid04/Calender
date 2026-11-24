"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useEffect, useState, useSyncExternalStore } from "react";
import { mergeNotes, type Note, type NoteImage } from "./notesCore";
import { supabase, useSync } from "./sync";

export * from "./notesCore";

/**
 * Notes live in their own Supabase table, one row each (see supabase/notes.sql), not in the planner document.
 * This device keeps a copy of every note so they show at once and work offline. A new or changed note is saved
 * here first and marked "to upload"; uploads retry until they work, so nothing written is lost.
 * Each device only pulls notes changed since its last pull.
 */

const KEY = "planner:notes:v1";
const COLUMNS =
  "id, space_id, section_id, project_id, part_id, task_id, author, kind, title, body, tidy, feeling, day, images, created_at, updated_at, deleted_at";

export type NotesStatus = "local" | "loading" | "ready" | "offline";

interface Saved {
  user: string | null;
  notes: Note[];
  pending: string[];
  /** The newest server updated_at seen: the next pull asks for anything after it. */
  pulledAt: string | null;
}

interface NotesState {
  status: NotesStatus;
  /** Every note that isn't deleted, newest first. */
  notes: Note[];
  /** How many are written here but not uploaded yet. */
  waiting: number;
}

let saved: Saved = { user: null, notes: [], pending: [], pulledAt: null };
let state: NotesState = { status: supabase ? "loading" : "local", notes: [], waiting: 0 };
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
let channel: RealtimeChannel | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;
let busy: Promise<void> | null = null;
let again = false;

/** Pull what changed, then upload what's waiting. One run at a time; a call during a run queues one more. */
async function syncNotes(): Promise<void> {
  if (!supabase || !userId) return;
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
    let q = supabase!.from("notes").select(COLUMNS).order("updated_at", { ascending: true }).limit(500);
    if (saved.pulledAt) q = q.gt("updated_at", saved.pulledAt);
    const { data, error } = await q;
    if (error) throw error;
    const rows = (data ?? []) as Note[];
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
    const { data, error } = await supabase!.from("notes").upsert({ ...row, user_id: userId }).select("updated_at").single();
    if (error) throw error;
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
    const { error } = await supabase!.storage.from("notes").upload(path, blob, { contentType: "image/jpeg", upsert: true });
    if (error) throw error;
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
  if (userId === id || !supabase) return;
  stop();
  load();
  // Someone else signing in on this device starts from nothing.
  if (saved.user && saved.user !== id) saved = { user: id, notes: [], pending: [], pulledAt: null };
  saved = { ...saved, user: id };
  userId = id;
  channel = supabase
    .channel(`notes:${id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "notes", filter: `user_id=eq.${id}` }, (payload) => {
      const row = payload.new as Note | undefined;
      if (!row?.id) return;
      saved = { ...saved, notes: mergeNotes(saved.notes, [row], new Set(saved.pending)) };
      persist();
      publish();
    })
    .subscribe();
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  window.addEventListener("online", onWake);
  void syncNotes();
}

function stop() {
  userId = null;
  if (channel) supabase?.removeChannel(channel);
  channel = null;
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

const signed = new Map<string, { url: string; until: number }>();

/** A link to show a note's picture: the local copy until it's uploaded, then a private link that lasts an hour. */
export function usePicture(img: NoteImage): string | null {
  const [got, setGot] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (img.local || !img.path || !supabase) return;
    let live = true;
    const hit = signed.get(img.path);
    const ready: Promise<string | null> =
      hit && hit.until > Date.now()
        ? Promise.resolve(hit.url)
        : supabase.storage
            .from("notes")
            .createSignedUrl(img.path, 3600)
            .then(({ data }) => {
              if (!data?.signedUrl) return null;
              signed.set(img.path, { url: data.signedUrl, until: Date.now() + 3500 * 1000 });
              return data.signedUrl;
            });
    void ready.then((url) => {
      if (live && url) setGot({ path: img.path, url });
    });
    return () => {
      live = false;
    };
  }, [img.local, img.path]);
  if (img.local) return img.local;
  return got && got.path === img.path ? got.url : null;
}
