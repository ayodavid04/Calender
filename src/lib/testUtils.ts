import type { Task } from "./types";

export function newTaskFor(
  id: string,
  title: string,
  day: string | null,
  time: string | null,
  duration: number,
  extra: Partial<Task> = {},
): Task {
  return {
    id,
    title,
    notes: "",
    listId: null,
    tags: [],
    priority: 0,
    day,
    time,
    duration,
    deadline: null,
    kind: "flexible",
    status: "todo",
    createdAt: "2026-10-01T00:00:00.000Z",
    closedAt: null,
    ...extra,
  };
}
