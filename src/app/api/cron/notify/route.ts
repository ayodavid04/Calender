import { svc } from "@/server/cloud";
import { sendToUser } from "@/server/send";

// A push to David's phone from outside the app: the Supabase watcher on the Cloudflare worker and
// laptop scripts (scripts/notify.mjs) call it. Web push needs Node, so it lives here, and it reads
// the devices from the planner API on Cloudflare, never from Supabase, so it still works when a
// Supabase project is blocked (which is exactly when the watcher needs it).
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("x-cron-secret") !== secret) return Response.json({ error: "Not allowed" }, { status: 401 });
  try {
    const b = (await req.json().catch(() => ({}))) as { title?: string; body?: string; url?: string; tag?: string };
    if (!b.title) return Response.json({ error: "title is required" }, { status: 400 });
    const { user_id } = await svc<{ user_id: string | null }>("owner");
    if (!user_id) return Response.json({ error: "No single owner account" }, { status: 409 });
    const result = await sendToUser(user_id, { title: b.title, body: b.body ?? "", url: b.url ?? "/", tag: b.tag ?? `notify-${Date.now()}` });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
