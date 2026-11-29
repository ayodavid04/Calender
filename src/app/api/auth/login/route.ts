import { checkPassword, readLogin, startSession } from "@/server/auth";
import { svc } from "@/server/cloud";

const fails = new Map<string, { n: number; until: number }>();

export async function POST(req: Request) {
  const { email, password } = await readLogin(req);
  if (!email || !password) return Response.json({ error: "Enter your email and password." }, { status: 400 });
  const f = fails.get(email);
  if (f && f.until > Date.now()) return Response.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  try {
    const user = await svc<{ id: string; email: string; pw_hash: string } | null>("user-by-email", { email });
    if (!user || !(await checkPassword(password, user.pw_hash))) {
      const n = (f?.n ?? 0) + 1;
      fails.set(email, { n, until: n >= 5 ? Date.now() + 10 * 60000 : 0 });
      return Response.json({ error: "Wrong email or password." }, { status: 401 });
    }
    fails.delete(email);
    return Response.json(await startSession(user));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
