import { hashPassword, readLogin, startSession } from "@/server/auth";
import { svc } from "@/server/cloud";

// Only the first account can be made (the planner is one person's), and only with PLANNER_OWNER_EMAIL if it's set.
export async function POST(req: Request) {
  const { email, password } = await readLogin(req);
  if (!email || password.length < 8) return Response.json({ error: "Use your email and a password of 8 or more characters." }, { status: 400 });
  const owner = process.env.PLANNER_OWNER_EMAIL?.toLowerCase();
  if (owner && email !== owner) return Response.json({ error: "Sign-ups are closed." }, { status: 403 });
  try {
    const { n } = await svc<{ n: number }>("user-count");
    if (n > 0) return Response.json({ error: "Sign-ups are closed. Sign in instead." }, { status: 403 });
    const { id } = await svc<{ id: string }>("create-user", { email, pw_hash: await hashPassword(password) });
    return Response.json(await startSession({ id, email }));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
