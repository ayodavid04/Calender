// Server-only: the Vercel side talking to the planner API on Cloudflare with the service secret.
// Never imported by browser code.

export function cloudConfigured() {
  return !!(process.env.PLANNER_API_URL && process.env.PLANNER_SVC_SECRET);
}

export async function svc<T>(path: string, body: unknown = {}): Promise<T> {
  const base = process.env.PLANNER_API_URL?.replace(/\/+$/, "");
  const secret = process.env.PLANNER_SVC_SECRET;
  if (!base || !secret) throw new Error("The planner API isn't configured (PLANNER_API_URL / PLANNER_SVC_SECRET)");
  const res = await fetch(`${base}/svc/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-svc-secret": secret },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `planner API ${res.status}`);
  return (await res.json()) as T;
}

/** The signed-in user behind an app token, or null. */
export async function userFromToken(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  const { user_id } = await svc<{ user_id: string | null }>("verify", { token });
  return user_id;
}
