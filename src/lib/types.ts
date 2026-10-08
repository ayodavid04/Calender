export type Priority = 0 | 1 | 2 | 3; // none, low, medium, high
export type Status = "todo" | "done" | "wont";
export type Kind = "flexible" | "fixed";

export interface Task {
  id: string;
  title: string;
  notes: string;
  listId: string | null; // null = Inbox
  tags: string[];
  priority: Priority;
  day: string | null; // "YYYY-MM-DD", local
  time: string | null; // "HH:mm", local; only set when day is set
  duration: number; // minutes
  deadline: string | null; // "YYYY-MM-DD"
  kind: Kind;
  status: Status;
  createdAt: string;
  closedAt: string | null;
  /** Set when the app couldn't find a new slot for it, e.g. "No free time before Fri". */
  issue?: string | null;
  /** Minutes before the start to remind. null/undefined = the defaults in settings. */
  reminders?: number[] | null;
  /** For syncing: the newest version of a task wins. */
  updatedAt?: string;
  /** Set on the copies a routine puts on the calendar. */
  routineId?: string | null;
  /** Which repeat this copy is: the day ("2026-10-07") or week and number ("2026-10-05#1"). */
  occurrence?: string | null;
  /** Steps to tick off inside the task (a routine's copies get the routine's steps). */
  checklist?: ChecklistItem[];
  /** Keep reminding until tapped. null/undefined = on for events and high priority. */
  nag?: boolean | null;
  /** Pomodoro sessions spent on it: the day and how many minutes. */
  focus?: { day: string; minutes: number }[];
  /** Eisenhower override: true/false pins it as urgent or not. null/undefined = worked out from its date. */
  urgent?: boolean | null;
  /** When the user tapped a reminder ("got it"), so the nagging stops. */
  ackAt?: string | null;
  /** Show a "N days to go" countdown for this. */
  countdown?: boolean;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export type RoutineFreq =
  | { type: "daily" }
  | { type: "days"; days: number[] } // 0 = Sunday ... 6 = Saturday
  | { type: "perWeek"; times: number };

export interface Routine {
  id: string;
  title: string;
  listId: string | null;
  duration: number; // minutes
  freq: RoutineFreq;
  /** It can only go between these times. */
  window: { start: string; end: string };
  /** Where it goes when that time is free. */
  ideal: string | null;
  priority: Priority;
  active: boolean;
  createdAt: string;
  /** Locked routines never move, like an appointment. */
  locked?: boolean;
  /** Steps copied onto each slot, e.g. Trading prep: news, levels, bias. */
  checklist?: string[];
  notes?: string;
  /** Minutes before each slot to remind. null/undefined = the routine default in settings. */
  reminders?: number[] | null;
  /** The slot is time for this list's to-dos: they show inside it and "Find a time" prefers it. */
  holdsTasks?: boolean;
}

export interface Hours {
  start: string; // "HH:mm"
  end: string; // "HH:mm"
  days: number[]; // 0 = Sunday ... 6 = Saturday
}

export interface List {
  id: string;
  name: string;
  color: string;
  folderId: string | null;
  order: number;
  /** When tasks in this list may be moved to. null = the normal working hours. */
  hours?: Hours | null;
}

export interface Settings {
  dayStart: string; // "HH:mm"
  dayEnd: string; // "HH:mm"
  /** Minutes before a timed task to send a reminder. 0 = when it starts. */
  reminders: number[];
  /** Same, for routine slots and for events (appointments). */
  routineReminders: number[];
  eventReminders: number[];
  /** Constant reminders: from the start, every `nagEvery` minutes, up to `nagTimes`, until tapped. */
  nagEvery: number;
  nagTimes: number;
  /** Countdown alerts this many days before (sent at 9am). */
  countdownAlerts: number[];
  /** Ask "Did you do it?" when a flexible task's time ends. */
  askAfter: boolean;
  /** How many times to ask again if there's no answer, and how far apart. */
  followUps: number;
  followUpEvery: number; // minutes
  /** Where the user is, so the reminder server knows what "3pm" means. */
  timeZone: string;
  /** Pomodoro lengths, in minutes. */
  focusMinutes: number;
  breakMinutes: number;
  /** Lets the phone widget read and add to this account. Made in Settings, never shown in the app. */
  widgetKey?: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  dayStart: "09:00",
  dayEnd: "21:00",
  reminders: [60, 30, 15, 5],
  routineReminders: [5],
  eventReminders: [1440, 60, 20, 5],
  nagEvery: 5,
  nagTimes: 6,
  countdownAlerts: [7, 1, 0],
  askAfter: true,
  followUps: 3,
  followUpEvery: 15,
  timeZone: "Europe/London",
  focusMinutes: 25,
  breakMinutes: 5,
};

export interface Folder {
  id: string;
  name: string;
  order: number;
  collapsed?: boolean;
}

export interface AppState {
  tasks: Task[];
  lists: List[];
  folders: Folder[];
  settings: Settings;
  routines?: Routine[];
  /** For syncing: when lists, folders, routines or settings last changed. */
  metaUpdatedAt?: string;
  /** For syncing: ids of deleted tasks and when, so a delete on one device sticks. */
  deleted?: Record<string, string>;
}

export type SmartView = "today" | "tomorrow" | "next7" | "events" | "overdue" | "inbox" | "closed";
export type ViewId = SmartView | `list:${string}` | `tag:${string}`;
