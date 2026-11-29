import { svc } from "@/server/cloud";

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (token) await svc("end-session", { token }).catch(() => {});
  return Response.json({ ok: true });
}
