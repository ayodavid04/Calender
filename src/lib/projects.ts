import type { AppState, Client, Project, Task } from "./types";

/** The three columns on a project board. */
export type Column = "todo" | "doing" | "done";

export const COLUMNS: { id: Column; title: string }[] = [
  { id: "todo", title: "To do" },
  { id: "doing", title: "Doing" },
  { id: "done", title: "Done" },
];

export const STATUS_NAMES: Record<Project["status"], string> = {
  planning: "Planning",
  active: "In progress",
  paused: "On hold",
  done: "Finished",
};

export const STAGE_NAMES: Record<Client["stage"], string> = {
  lead: "Lead",
  client: "Client",
  past: "Past client",
};

/** Every task in a project, Won't Do ones included. */
export function projectTasks(state: AppState, projectId: string): Task[] {
  return state.tasks.filter((t) => t.projectId === projectId);
}

/** How far along: done out of everything that still counts (Won't Do is left out). */
export function progress(tasks: Task[]): { done: number; total: number; pct: number } {
  const counted = tasks.filter((t) => t.status !== "wont");
  const done = counted.filter((t) => t.status === "done").length;
  const total = counted.length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function columnOf(t: Task): Column | null {
  if (t.status === "done") return "done";
  if (t.status === "wont") return null;
  return t.doing ? "doing" : "todo";
}

/** What changes on a task when it's dragged to another column. */
export function moveToColumn(t: Task, to: Column, now = new Date().toISOString()): Partial<Task> {
  if (to === "done") return { status: "done", closedAt: t.status === "done" ? t.closedAt : now, doing: null };
  return { status: "todo", closedAt: null, doing: to === "doing" ? true : null };
}

export interface LogLine {
  id: string;
  at: string;
  text: string;
  /** A finished task (tap to open it) or a note written in the log. */
  kind: "task" | "note";
}

/** "Done so far": finished tasks and log notes together, newest first. */
export function doneSoFar(project: Project, tasks: Task[]): LogLine[] {
  const lines: LogLine[] = [
    ...tasks.filter((t) => t.status === "done" && t.closedAt).map((t) => ({ id: t.id, at: t.closedAt!, text: t.title, kind: "task" as const })),
    ...project.log.map((l) => ({ id: l.id, at: l.at, text: l.text, kind: "note" as const })),
  ];
  return lines.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** Projects in the order they're shown: in progress first, finished last. */
export function sortProjects(projects: Project[]): Project[] {
  const rank: Record<Project["status"], number> = { active: 0, planning: 1, paused: 2, done: 3 };
  return [...projects].sort((a, b) => rank[a.status] - rank[b.status] || (a.createdAt < b.createdAt ? -1 : 1));
}

/** What to pick up next on a project: something already started, else the most important open one. */
export function nextUp(tasks: Task[]): Task | undefined {
  const open = tasks.filter((t) => t.status === "todo");
  return open.find((t) => t.doing) ?? [...open].sort((a, b) => b.priority - a.priority || ((a.day ?? a.deadline ?? "9999") < (b.day ?? b.deadline ?? "9999") ? -1 : 1) || (a.title < b.title ? -1 : 1))[0];
}
