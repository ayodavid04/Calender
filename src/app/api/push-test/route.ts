import { sendToUser, serviceClient } from "@/server/send";

// "Send a test notification" from Settings. Only works for the signed-in user's own devices.
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Not signed in" }, { status: 401 });

  try {
    const db = serviceClient();
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return Response.json({ error: "Not signed in" }, { status: 401 });
    const result = await sendToUser(db, data.user.id, {
      title: "Notifications are on",
      body: "This is what your reminders will look like.",
      url: "/",
      tag: "test",
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
