"use client";

import { accessToken, savePushSubscription } from "./sync";

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Opened from the home screen icon rather than a Safari tab. iPhones only allow push here. */
export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const register = () => navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });

/** Registers the service worker on the live site (in development it would cache stale code). */
export function registerServiceWorker() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  register().catch(() => {});
}

/**
 * iPhone keeps a home screen app paused in the background, so it rarely reloads by itself.
 * Each time it comes back into view, check whether a newer version is live and reload onto it.
 */
export function reloadWhenUpdated() {
  if (process.env.NODE_ENV !== "production") return;
  const mine = process.env.NEXT_PUBLIC_BUILD;
  let checking = false;
  const check = async () => {
    if (document.visibilityState !== "visible" || checking || !mine) return;
    checking = true;
    try {
      const res = await fetch("/api/version", { cache: "no-store" });
      const { build } = (await res.json()) as { build?: string };
      if (build && build !== mine) {
        await navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
        window.location.reload();
      }
    } catch {
      // offline: try again next time
    } finally {
      checking = false;
    }
  };
  document.addEventListener("visibilitychange", check);
  // A window that stays open and on screen never fires visibilitychange, so also check when it's
  // clicked into and every few minutes. Otherwise it keeps running old code after a deploy.
  window.addEventListener("focus", check);
  setInterval(check, 5 * 60 * 1000);
  void check();
}

export async function hasSubscription(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Asks permission and registers this device for reminders. Returns an error message, or null when it worked. */
export async function enablePush(): Promise<string | null> {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) return "Push keys are missing from the app's settings.";
  if (!pushSupported()) return "This browser can't receive notifications.";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return isIOS()
      ? "Notifications are blocked. Turn them on in iPhone Settings > Notifications > Planner."
      : "Notifications are blocked for this site in your browser settings.";
  }
  try {
    const reg = await register();
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
    await savePushSubscription(sub);
    return null;
  } catch (e) {
    return `Couldn't turn notifications on: ${(e as Error).message}`;
  }
}

/**
 * Re-registers this device's existing push subscription with the planner API on every sign-in.
 * Devices that turned notifications on before the move to Cloudflare (29 Nov 2026) kept their
 * browser subscription but were never saved in the new database, so no reminder reached them.
 * Saving is an upsert, so doing it every launch is harmless.
 */
export async function resavePushSubscription() {
  try {
    if (process.env.NODE_ENV !== "production" || !pushSupported() || Notification.permission !== "granted") return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await savePushSubscription(sub);
  } catch {
    // offline or signed out: the next launch tries again
  }
}

export async function sendTestPush(): Promise<string> {
  const token = await accessToken();
  if (!token) return "Sign in first.";
  const res = await fetch("/api/push-test", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  const body = (await res.json().catch(() => ({}))) as { sent?: number; devices?: number; error?: string };
  if (!res.ok) return body.error ?? "Something went wrong.";
  if (!body.devices) return "No devices have notifications on yet.";
  return `Sent to ${body.sent} of ${body.devices} device${body.devices === 1 ? "" : "s"}.`;
}
