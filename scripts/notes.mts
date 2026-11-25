// The planner's notes, from the laptop. Uses the service key in .env.local, so it only ever runs here.
//
//   npx -y tsx C:/dev/planner/scripts/notes.mts sync            write each project's notes into <its folder>/notes/
//   npx -y tsx C:/dev/planner/scripts/notes.mts sync --watch    the same, then keep checking once a minute
//                                                    (and David's notes on a project's tasks go under that task's
//                                                    "## AW 2.3 ..." header in <folder>/docs/notes.md, his build log)
//   npx -y tsx C:/dev/planner/scripts/notes.mts sync --dry      show what would go into the build logs, write nothing
//                                                    (and the other way: each "## AW x.y" section he writes in
//                                                    docs/notes.md becomes a note on that task in the planner)
//   npx -y tsx C:/dev/planner/scripts/notes.mts todo            David's notes that have no write-up yet (JSON)
//   npx -y tsx C:/dev/planner/scripts/notes.mts tidy --file x.json    save write-ups: [{ "id": "...", "tidy": "..." }]
//   npx -y tsx C:/dev/planner/scripts/notes.mts read [--project AdventureWorks] [--space Career [--section X]] [--days 7]
//   npx -y tsx C:/dev/planner/scripts/notes.mts add --space Career [--section X] [--project X] [--part X] [--kind agent] --text "..."
//                                                    (--section is a section of the space, e.g. --space Trading --section "Claude's calls")
//                                                    (or --file note.txt for the words)
//
// Agents only ever fill `tidy` on David's notes, and write notes of their own with author "claude".
// The notes/ folder in each repo is listed in that repo's .git/info/exclude, so it never reaches GitHub.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import { NOTE_TYPE_NAMES, mergeBuildLog, noteMarkdown, parseBuildLog, slug, taskCode, type Note, type NoteImage, type NoteType } from "../src/lib/notesCore";
import { sectionPath, withInside } from "../src/lib/spaces";
import type { List, Project, Task } from "../src/lib/types";

const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const COLUMNS = "id, space_id, section_id, project_id, part_id, task_id, author, kind, title, body, tidy, feeling, day, images, created_at, updated_at, deleted_at";
const CACHE_DIR = `${root}/.notes-sync`;
const CACHE = `${CACHE_DIR}/cache.json`;

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (name: string) => args.includes(`--${name}`);

// ---------- the planner document: only the parts asked for, never the whole thing ----------

let userId = "";
async function plannerParts(withTasks: boolean): Promise<{ lists: List[]; projects: Project[]; tasks: Task[] }> {
  const cols = `user_id, lists:data->lists, projects:data->projects${withTasks ? ", tasks:data->tasks" : ""}`;
  const { data, error } = await db.from("app_state").select(cols).limit(1).single();
  if (error) throw error;
  userId = data.user_id;
  return { lists: data.lists ?? [], projects: data.projects ?? [], tasks: data.tasks ?? [] };
}

async function myId(): Promise<string> {
  if (userId) return userId;
  const { data, error } = await db.from("app_state").select("user_id").limit(1).single();
  if (error) throw error;
  return (userId = data.user_id);
}

// ---------- every note, kept in a cache on this laptop so each check only asks for what changed ----------

interface Cache {
  /** Bumped when the columns change, so an old cache is pulled again from scratch. */
  v?: number;
  pulledAt: string | null;
  notes: Note[];
}
const CACHE_VERSION = 2; // 2: notes have section_id

function loadCache(): Cache {
  try {
    const c = JSON.parse(readFileSync(CACHE, "utf8")) as Cache;
    if (c.v === CACHE_VERSION) return c;
  } catch {
    // no cache yet
  }
  return { v: CACHE_VERSION, pulledAt: null, notes: [] };
}

/** Pull what changed. Returns the cache and the notes that changed this time. */
async function pull(): Promise<{ cache: Cache; changed: Note[] }> {
  const cache = loadCache();
  const changed: Note[] = [];
  const me = await myId();
  for (;;) {
    let q = db.from("notes").select(COLUMNS).eq("user_id", me).order("updated_at", { ascending: true }).limit(500);
    if (cache.pulledAt) q = q.gt("updated_at", cache.pulledAt);
    const { data, error } = await q;
    if (error) throw error;
    const rows = (data ?? []) as Note[];
    if (!rows.length) break;
    const byId = new Map(cache.notes.map((n) => [n.id, n]));
    for (const r of rows) byId.set(r.id, { ...r, images: Array.isArray(r.images) ? r.images : [] });
    cache.notes = [...byId.values()];
    cache.pulledAt = rows[rows.length - 1].updated_at;
    changed.push(...rows);
    if (rows.length < 500) break;
  }
  if (changed.length) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(CACHE, JSON.stringify(cache));
  }
  return { cache, changed };
}

const live = (notes: Note[]) => notes.filter((n) => !n.deleted_at).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

// ---------- writing a project's notes into its repo ----------

const writeIfChanged = (file: string, text: string) => {
  if (existsSync(file) && readFileSync(file, "utf8") === text) return false;
  writeFileSync(file, text);
  return true;
};

/** Keep notes/ out of git on this laptop, without touching the repo's own .gitignore. */
function excludeFromGit(folder: string) {
  const info = join(folder, ".git", "info");
  if (!existsSync(join(folder, ".git"))) return;
  mkdirSync(info, { recursive: true });
  const file = join(info, "exclude");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (!text.split(/\r?\n/).some((l) => l.trim() === "/notes/" || l.trim() === "notes/"))
    writeFileSync(file, `${text}${text && !text.endsWith("\n") ? "\n" : ""}# planner notes: private, never committed\n/notes/\n`);
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
const firstLine = (n: Note) => (n.title || n.body.split("\n")[0] || "(picture)").slice(0, 90);

async function writeProject(project: Project, notes: Note[], tasks: Map<string, Task>): Promise<number> {
  const folder = project.folder!;
  if (!existsSync(folder)) {
    console.log(`  ${project.name}: folder ${folder} isn't on this laptop, skipped`);
    return 0;
  }
  excludeFromGit(folder);
  const dir = join(folder, "notes");
  mkdirSync(join(dir, "images"), { recursive: true });

  const mine = live(notes.filter((n) => n.project_id === project.id));
  const parts = new Map(project.features.map((f) => [f.id, f]));
  const md = (n: Note) =>
    noteMarkdown(n, { partTitle: n.part_id ? parts.get(n.part_id)?.title : undefined, taskTitle: n.task_id ? tasks.get(n.task_id)?.title : undefined });

  // One file per part, decisions together, and the rest in general.md.
  const files = new Map<string, string>();
  const reserved = new Set(["readme", "decisions", "general"]);
  const partFile = new Map<string, string>();
  for (const f of project.features) {
    let name = slug(f.title);
    if (reserved.has(name)) name = `part-${name}`;
    while ([...partFile.values()].includes(`${name}.md`)) name = `${name}-2`;
    partFile.set(f.id, `${name}.md`);
  }
  const section = (title: string, intro: string, list: Note[]) =>
    [`# ${title}`, "", intro, "", ...list.flatMap((n) => [md(n), "", "---", ""])].join("\n");

  const decisions = mine.filter((n) => n.kind === "decision");
  files.set("decisions.md", section("Decisions", `Every decision on ${project.name}, newest first. ${decisions.length} so far.`, decisions));
  const general = mine.filter((n) => !n.part_id || !parts.has(n.part_id));
  files.set("general.md", section("General notes", `Notes on ${project.name} that aren't about one part, newest first.`, general));
  for (const f of project.features) {
    const list = mine.filter((n) => n.part_id === f.id);
    if (!list.length) continue;
    files.set(partFile.get(f.id)!, section(f.title, `Part of ${project.name}. ${list.length} note${list.length === 1 ? "" : "s"}, newest first.`, list));
  }

  const fileRows = [
    "- `decisions.md`: every decision, newest first.",
    ...project.features
      .filter((f) => files.has(partFile.get(f.id)!))
      .map((f) => `- \`${partFile.get(f.id)}\`: ${f.title} (${mine.filter((n) => n.part_id === f.id).length})`),
    "- `general.md`: notes that aren't about one part.",
    "- `images/`: pictures from the notes, named after the note.",
  ];
  files.set(
    "README.md",
    [
      `# Notes on ${project.name}`,
      "",
      "David's notes on this project, written in his planner and copied here by the planner's notes script",
      "(C:/dev/planner/scripts/notes.mts). This folder is rewritten every time, so don't edit it here: write in the",
      "planner, or add a note with `npx -y tsx C:/dev/planner/scripts/notes.mts add --project \"" + project.name + "\" --text \"...\"`.",
      "",
      "It's private. The folder is listed in .git/info/exclude, so it is never committed or pushed.",
      "",
      "## How to read a note",
      "",
      "Each note says when it was written, what kind it is (Session: how a work session went; Decision: something",
      "settled and why; Evidence: something found or proved; Note: anything else), the part and task it's about,",
      "how David felt if he picked a feeling, then **David's words exactly as he wrote them**. \"Claude's write-up\" under",
      "a note is Claude's plain version of the same thing, for the next agent. David's words come first.",
      "",
      "## Files",
      "",
      ...fileRows,
      "",
      "## Latest",
      "",
      ...(mine.length ? mine.slice(0, 8).map((n) => `- ${day(n.created_at)}, ${NOTE_TYPE_NAMES[n.kind]}${n.part_id && parts.get(n.part_id) ? ` (${parts.get(n.part_id)!.title})` : ""}: ${firstLine(n)}`) : ["Nothing written yet."]),
      "",
    ].join("\n"),
  );

  let wrote = 0;
  for (const [name, text] of files) if (writeIfChanged(join(dir, name), text)) wrote++;
  // Part files for parts that no longer have notes (or were renamed) go.
  for (const name of readdirSync(dir)) if (name.endsWith(".md") && !files.has(name)) rmSync(join(dir, name));

  // Pictures: fetched once, kept.
  for (const n of mine)
    for (let i = 0; i < n.images.length; i++) {
      const img = n.images[i];
      const file = join(dir, "images", `${n.id}-${i}.jpg`);
      if (!img.path || existsSync(file)) continue;
      const { data, error } = await db.storage.from("notes").download(img.path);
      if (error) {
        console.log(`  picture on ${n.id} didn't download: ${error.message}`);
        continue;
      }
      writeFileSync(file, Buffer.from(await data.arrayBuffer()));
      wrote++;
    }
  console.log(`  ${project.name}: ${mine.length} notes, ${wrote} file${wrote === 1 ? "" : "s"} updated in ${dir}`);
  return wrote;
}

/** The same id every time for one section of one project's build log, so a re-read updates the note, never adds one. */
function buildLogId(projectId: string, code: string): string {
  const h = createHash("sha1").update(`buildlog:${projectId}:${code}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Width and height of a PNG or JPEG, from its bytes. */
function pictureSize(b: Buffer): { w: number; h: number } {
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  for (let i = 2; i < b.length - 9; ) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  return { w: 4, h: 3 };
}

/**
 * The other way: what David writes in Cursor under each "## AW x.y" header in docs/notes.md becomes one note on that
 * task in the planner (pictures too). The file is where those words live, so an edit there updates the note.
 * Returns the ids it owns, so they are never written back into the file.
 */
async function importBuildLog(project: Project, notes: Note[], tasks: Task[], dry: boolean): Promise<Set<string>> {
  const owned = new Set<string>();
  const file = join(project.folder!, "docs", "notes.md");
  if (!existsSync(file)) return owned;
  const sections = parseBuildLog(readFileSync(file, "utf8"));
  const theirs = tasks.filter((t) => t.projectId === project.id);
  const me = await myId();
  let changed = 0;
  // Notes from the file keep the file's order (the order he did them in): each one is stamped just after the one
  // above it, so a batch read in at once doesn't all land on the same second.
  let prev = "";
  for (const sec of sections) {
    const id = buildLogId(project.id, sec.code);
    owned.add(id);
    const task = theirs.find((t) => taskCode(t.title) === sec.code);
    const old = notes.find((n) => n.id === id);
    const images: NoteImage[] = [];
    for (const rel of sec.images) {
      const abs = join(project.folder!, "docs", rel);
      if (!existsSync(abs)) continue;
      const path = `${me}/${id}/${basename(rel)}`;
      const had = old?.images.find((x) => x.path === path);
      if (had) {
        images.push(had);
        continue;
      }
      const bytes = readFileSync(abs);
      if (!dry) {
        const { error } = await db.storage
          .from("notes")
          .upload(path, bytes, { contentType: /\.png$/i.test(abs) ? "image/png" : "image/jpeg", upsert: true });
        if (error) {
          console.log(`  picture ${rel} didn't upload: ${error.message}`);
          continue;
        }
      }
      images.push({ path, ...pictureSize(bytes) });
    }
    // A header with only a placeholder picture (not taken yet) and no words isn't a note yet.
    if (!sec.body.trim() && !images.length) continue;
    let createdAt = old && !old.deleted_at ? old.created_at : new Date().toISOString();
    if (prev && Date.parse(createdAt) <= Date.parse(prev)) createdAt = new Date(Date.parse(prev) + 1000).toISOString();
    prev = createdAt;
    const same =
      old &&
      !old.deleted_at &&
      old.body === sec.body &&
      old.task_id === (task?.id ?? null) &&
      Date.parse(old.created_at) === Date.parse(createdAt) &&
      JSON.stringify(old.images.map((x) => x.path)) === JSON.stringify(images.map((x) => x.path));
    if (same) continue;
    changed++;
    if (dry) {
      console.log(`  would ${old ? "update" : "add"} ${sec.header}${task ? "" : " (no task with that number, goes on the project)"}`);
      continue;
    }
    const row = {
      id,
      user_id: me,
      space_id: project.listId ?? null,
      section_id: null,
      project_id: project.id,
      part_id: task?.featureId ?? null,
      task_id: task?.id ?? null,
      author: "me",
      kind: "note",
      title: null,
      body: sec.body,
      tidy: old?.tidy ?? null,
      feeling: null,
      day: null,
      images,
      created_at: createdAt,
      deleted_at: null,
    };
    const { error } = await db.from("notes").upsert(row);
    if (error) throw error;
  }
  if (changed && !dry) console.log(`  ${project.name}: ${changed} section${changed === 1 ? "" : "s"} of docs/notes.md now in the planner`);
  return owned;
}

/**
 * David's own notes on this project's tasks, added under each task's header in the repo's docs/notes.md (the build
 * log he keeps in Cursor). Only adds: anything already in the file, and anything he changes there later, is kept.
 */
async function writeBuildLog(project: Project, notes: Note[], tasks: Map<string, Task>, dry: boolean, fromFile: Set<string>) {
  const file = join(project.folder!, "docs", "notes.md");
  if (!existsSync(file)) return;
  const picked = live(notes)
    .filter((n) => !fromFile.has(n.id) && n.project_id === project.id && n.author === "me" && n.task_id && tasks.get(n.task_id)?.projectId === project.id)
    .reverse(); // oldest first, so they read in order under each header
  if (!picked.length) return;
  const shotDir = join(project.folder!, "docs", "screenshots", "build");
  const entries = [];
  for (const n of picked) {
    const task = tasks.get(n.task_id!)!;
    const code = (taskCode(task.title) ?? "note").replace(/\s+/g, "-");
    const images: string[] = [];
    for (let i = 0; i < n.images.length; i++) {
      const img = n.images[i];
      const name = `${code}-planner-${n.id.slice(0, 8)}-${i + 1}.jpg`;
      images.push(`screenshots/build/${name}`);
      if (dry || !img.path || existsSync(join(shotDir, name))) continue;
      const { data, error } = await db.storage.from("notes").download(img.path);
      if (error) {
        console.log(`  picture on ${n.id} didn't download: ${error.message}`);
        continue;
      }
      mkdirSync(shotDir, { recursive: true });
      writeFileSync(join(shotDir, name), Buffer.from(await data.arrayBuffer()));
    }
    const body = [n.kind === "decision" && n.title ? `Decision: ${n.title}` : "", n.body].filter(Boolean).join("\n");
    entries.push({ id: n.id, header: task.title, body, images });
  }
  const before = readFileSync(file, "utf8");
  const { text, added } = mergeBuildLog(before, entries);
  if (!added) return;
  if (dry) {
    console.log(`  ${project.name}: would add ${added} note${added === 1 ? "" : "s"} to docs/notes.md`);
    return;
  }
  writeFileSync(file, text);
  console.log(`  ${project.name}: ${added} note${added === 1 ? "" : "s"} added to docs/notes.md`);
}

async function sync(onlyProjects?: Set<string>) {
  const { cache } = await pull();
  const { projects, tasks } = await plannerParts(true);
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const withFolder = projects.filter((p) => p.folder && (!onlyProjects || onlyProjects.has(p.id)));
  if (!withFolder.length) console.log("No project has a folder set yet (edit a project in the planner, Folder on your laptop).");
  for (const p of withFolder) {
    const fromFile = await importBuildLog(p, cache.notes, tasks, has("dry"));
    if (!has("dry")) await writeProject(p, cache.notes, taskMap);
    await writeBuildLog(p, cache.notes, taskMap, has("dry"), fromFile);
  }
}

async function watch() {
  await sync();
  console.log(`Watching for new notes (every minute). ${new Date().toLocaleTimeString("en-GB")}`);
  let lastFull = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 60_000));
    try {
      const { changed } = await pull();
      // Every half hour, a full pass picks up a new folder or a renamed part.
      if (Date.now() - lastFull > 30 * 60_000) {
        lastFull = Date.now();
        await sync();
        continue;
      }
      const touched = new Set(changed.map((n) => n.project_id).filter((x): x is string => !!x));
      if (touched.size) await sync(touched);
    } catch (e) {
      console.log(`Check failed, trying again in a minute: ${(e as Error).message}`);
    }
  }
}

// ---------- write-ups and agent notes ----------

const find = <T extends { id: string }>(items: T[], text: string | undefined, name: (x: T) => string, what: string): T | undefined => {
  if (!text) return undefined;
  const t = text.toLowerCase();
  const hit = items.find((x) => x.id === text) ?? items.find((x) => name(x).toLowerCase() === t) ?? items.find((x) => name(x).toLowerCase().includes(t));
  if (!hit) throw new Error(`No ${what} matches "${text}". Try one of: ${items.map(name).join(", ")}`);
  return hit;
};

/** --section "My calls" (or "Gold"): a section of the space given with --space. */
function sectionFlag(space: List | undefined) {
  const text = flag("section");
  if (!text) return undefined;
  if (!space) throw new Error("--section needs --space, e.g. --space Trading --section \"Claude's calls\"");
  return find(space.sections ?? [], text, (x) => x.name, `section of ${space.name}`);
}

async function todo() {
  const { cache } = await pull();
  const { lists, projects, tasks } = await plannerParts(true);
  const waiting = live(cache.notes).filter((n) => n.author === "me" && !n.tidy && n.body.trim() && (["session", "day", "note", "decision", "evidence"] as NoteType[]).includes(n.kind));
  const out = waiting.reverse().map((n) => {
    const project = projects.find((p) => p.id === n.project_id);
    return {
      id: n.id,
      written: new Date(n.created_at).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
      kind: NOTE_TYPE_NAMES[n.kind],
      space: lists.find((l) => l.id === n.space_id)?.name ?? null,
      section: lists.find((l) => l.id === n.space_id)?.sections?.find((x) => x.id === n.section_id)?.name ?? null,
      project: project?.name ?? null,
      part: project?.features.find((f) => f.id === n.part_id)?.title ?? null,
      task: tasks.find((t) => t.id === n.task_id)?.title ?? null,
      feeling: n.feeling,
      title: n.title,
      words: n.body,
      pictures: n.images.length,
    };
  });
  console.log(JSON.stringify(out, null, 2));
}

async function tidy() {
  const file = flag("file");
  if (!file) throw new Error("Give the write-ups as a JSON file: --file x.json with [{ \"id\": \"...\", \"tidy\": \"...\" }]");
  const items = JSON.parse(readFileSync(file, "utf8")) as { id: string; tidy: string }[];
  for (const { id, tidy } of items) {
    if (!id || !tidy?.trim()) continue;
    // Only the write-up changes. David's words are never touched.
    const { error } = await db.from("notes").update({ tidy: tidy.trim() }).eq("id", id);
    if (error) throw error;
  }
  console.log(`Saved ${items.length} write-up${items.length === 1 ? "" : "s"}.`);
}

async function read() {
  const { cache } = await pull();
  const { lists, projects, tasks } = await plannerParts(true);
  const project = find(projects, flag("project"), (p) => p.name, "project");
  const space = find(lists, flag("space"), (l) => l.name, "space");
  const section = sectionFlag(space);
  const inside = section ? withInside(space, section.id) : null;
  const days = Number(flag("days") ?? 14);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const shown = live(cache.notes).filter(
    (n) =>
      n.created_at >= since &&
      (!project || n.project_id === project.id) &&
      (!space || n.space_id === space.id) &&
      (!inside || (!!n.section_id && inside.includes(n.section_id))),
  );
  const where = space ? ` in ${[space.name, ...sectionPath(space, section?.id).map((x) => x.name)].join(" > ")}` : "";
  console.log(`# Notes${project ? ` on ${project.name}` : ""}${where}, last ${days} days (${shown.length})\n`);
  for (const n of shown) {
    const p = projects.find((x) => x.id === n.project_id);
    console.log(noteMarkdown(n, { partTitle: p?.features.find((f) => f.id === n.part_id)?.title, taskTitle: n.task_id ? taskMap.get(n.task_id)?.title : undefined }));
    const l = lists.find((x) => x.id === n.space_id);
    const at = l ? [l.name, ...sectionPath(l, n.section_id).map((x) => x.name)].join(" > ") : null;
    console.log(`(${[at, p?.name].filter(Boolean).join(", ") || "journal"})\n`);
  }
}

async function add() {
  const text = flag("file") ? readFileSync(flag("file")!, "utf8") : flag("text");
  if (!text?.trim()) throw new Error('Give the words: --text "..." or --file note.txt');
  const { lists, projects } = await plannerParts(false);
  const project = find(projects, flag("project"), (p) => p.name, "project");
  const part = project ? find(project.features, flag("part"), (f) => f.title, "part") : undefined;
  const space = find(lists, flag("space"), (l) => l.name, "space") ?? lists.find((l) => l.id === project?.listId);
  const section = sectionFlag(space);
  const kind = (flag("kind") ?? "agent") as NoteType;
  if (!(kind in NOTE_TYPE_NAMES)) throw new Error(`--kind is one of ${Object.keys(NOTE_TYPE_NAMES).join(", ")}`);
  const now = new Date().toISOString();
  const row = {
    id: randomUUID(),
    user_id: await myId(),
    space_id: space?.id ?? null,
    section_id: section?.id ?? null,
    project_id: project?.id ?? null,
    part_id: part?.id ?? null,
    task_id: null,
    author: flag("author") ?? "claude",
    kind,
    title: flag("title") ?? null,
    body: text.trim(),
    tidy: null,
    feeling: null,
    day: null,
    images: [],
    created_at: now,
  };
  const { error } = await db.from("notes").insert(row);
  if (error) throw error;
  console.log(`Added to ${[space?.name, ...sectionPath(space, section?.id).map((x) => x.name), project?.name, part?.title].filter(Boolean).join(" / ") || "the journal"}.`);
}

const run: Record<string, () => Promise<void>> = { sync: () => (has("watch") ? watch() : sync()), todo, tidy, read, add };
if (!cmd || !run[cmd]) {
  console.log("notes.mts sync [--watch] | todo | tidy --file x.json | read [--project X] [--space X [--section X]] [--days N] | add --text ...");
  process.exit(1);
}
await run[cmd]();
