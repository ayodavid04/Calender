"use client";

/**
 * The planner's data API on Cloudflare (see cloud/src/index.ts). The session token lives on this device only.
 * Without NEXT_PUBLIC_PLANNER_API_URL the app runs on this device's storage ("local" mode).
 */

export const API = (process.env.NEXT_PUBLIC_PLANNER_API_URL ?? "").replace(/\/+$/, "");
export const cloudEnabled = !!API;

const TOKEN_KEY = "planner:token";
const USER_KEY = "planner:user";

export interface User {
  id: string;
  email: string;
}

export function savedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function savedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function saveLogin(token: string | null, user: User | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // private mode: signed in for this visit only
  }
}

export class SignedOut extends Error {}

/** A call to the API as the signed-in user. Throws SignedOut on 401 so the app can show the sign-in screen. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = savedToken();
  if (!API || !token) throw new SignedOut("Not signed in");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...(init.body && !(init.body instanceof Blob) ? { "content-type": "application/json" } : {}), ...init.headers, authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (res.status === 401) throw new SignedOut("Not signed in");
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** A link for a stored picture (an <img> can't send the token as a header). */
export function fileUrl(path: string): string | null {
  const token = savedToken();
  return API && token ? `${API}/files/${path.split("/").map(encodeURIComponent).join("/")}?t=${token}` : null;
}
