import { runReminders } from "@/server/send";

// Called every minute by a Supabase cron job (pg_cron + pg_net), so reminders go out without
// depending on Netlify's scheduled functions, which only run on production deploys.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("x-cron-secret") !== secret) return Response.json({ error: "Not allowed" }, { status: 401 });
  try {
    return Response.json(await runReminders(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
