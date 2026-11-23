import { serviceClient } from "@/server/send";
import { localToUtc } from "@/server/reminders";
import { localNow, taskFromText, widgetData } from "@/server/widget";
import { DEFAULT_SETTINGS, type AppState } from "@/lib/types";

// The phone widget (Scriptable) and its "add a task" prompt. The key comes from Settings > Phone widget
// and only ever reaches the user's own phone; anyone without it gets nothing.

async function findUser(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (key.length < 32) return null;
  const db = serviceClient();
  // The desk widget polls every minute, so read the slim slice (today and tomorrow), not the whole document.
  const { data: rows, error } = await db.rpc("planner_slim", { p_widget_key: key, p_days_back: 1, p_days_ahead: 1 });
  const data = (rows as { user_id: string; data: AppState }[] | null)?.[0];
  if (error || !data) return null;
  const state = data.data as AppState;
  return { db, userId: data.user_id as string, state: { ...state, settings: { ...DEFAULT_SETTINGS, ...state.settings } } };
}

const noStore = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  try {
    const found = await findUser(req);
    if (!found) return Response.json({ error: "Widget key not recognised. Copy the script again from Settings." }, { status: 401 });
    const tz = found.state.settings.timeZone || "Europe/London";
    const { day, time } = localNow(tz);
    const data = widgetData(found.state, day, time, (d, t) => new Date(localToUtc(d, t, tz)).toISOString());
    return Response.json({ ...data, today: day }, { headers: noStore });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const found = await findUser(req);
    if (!found) return Response.json({ error: "Widget key not recognised. Copy the script again from Settings." }, { status: 401 });
    const body = (await req.json().catch(() => ({}))) as { text?: string };
    const text = (body.text ?? "").trim().slice(0, 300);
    if (!text) return Response.json({ error: "Nothing to add" }, { status: 400 });

    const tz = found.state.settings.timeZone || "Europe/London";
    const { day, time } = localNow(tz);
    const [y, m, d] = day.split("-").map(Number);
    const [h, min] = time.split(":").map(Number);
    // chrono reads dates in the server's own zone, so hand it the user's wall-clock time as a local Date.
    const wallClock = new Date(y, m - 1, d, h, min);
    const nowIso = new Date().toISOString();
    const task = taskFromText(text, found.state, wallClock, crypto.randomUUID(), nowIso);

    // Re-read just before writing so a change made on another device a moment ago isn't lost.
    const { data: latest, error: readError } = await found.db.from("app_state").select("data").eq("user_id", found.userId).single();
    if (readError) throw readError;
    const current = latest.data as AppState;
    const next: AppState = { ...current, tasks: [...current.tasks, task] };
    const { error } = await found.db.from("app_state").update({ data: next, updated_at: nowIso }).eq("user_id", found.userId);
    if (error) throw error;

    return Response.json({ ok: true, title: task.title, day: task.day, time: task.time }, { headers: noStore });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
