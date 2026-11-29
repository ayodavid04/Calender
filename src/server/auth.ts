import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { svc } from "./cloud";

// Passwords are hashed here (Node, scrypt) and only the hash goes to the planner API.
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Makes a session for the user and returns what the app stores. */
export async function startSession(user: { id: string; email: string }) {
  const { token } = await svc<{ token: string }>("session", { user_id: user.id });
  return { token, user: { id: user.id, email: user.email } };
}

export async function readLogin(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  return { email: (b.email ?? "").trim().toLowerCase(), password: b.password ?? "" };
}
