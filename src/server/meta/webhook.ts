// Meta webhooks for Instagram and Messenger DMs: the verify handshake, the signature check, and turning
// a delivery into a flat list of messages. No imports and only Web APIs (crypto.subtle, TextEncoder),
// so the same file runs in Next.js, Node and a Supabase edge function (Deno).

export type Channel = "ig" | "fb";

export interface Attachment {
  /** Meta's type: image, video, audio, file, sticker, ig_reel, story_mention... or "unsupported". */
  type: string;
  /** Meta's copy of the file. These links expire after a while. */
  url: string | null;
}

export interface MetaMessage {
  channel: Channel;
  /** The business's own account it came to: the Page id or the Instagram account id. */
  accountId: string;
  /** The other person: their Page-scoped id (Messenger) or Instagram-scoped id. */
  contactId: string;
  /** "out" is an echo: something the business sent from Instagram, Messenger or Business Suite. */
  direction: "in" | "out";
  mid: string;
  text: string | null;
  attachments: Attachment[];
  sentAt: string; // ISO
}

const enc = new TextEncoder();

/** Compares without stopping at the first difference, so the time taken gives nothing away. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * The GET Meta sends when the webhook is saved in the app dashboard. Returns the challenge to send back,
 * or null when the token doesn't match (or none is set, so nobody can guess an empty one).
 */
export function verifyChallenge(params: URLSearchParams, verifyToken: string | undefined): string | null {
  const challenge = params.get("hub.challenge");
  if (!verifyToken || params.get("hub.mode") !== "subscribe" || challenge === null) return null;
  return sameText(params.get("hub.verify_token") ?? "", verifyToken) ? challenge : null;
}

/** X-Hub-Signature-256 is "sha256=" and the HMAC-SHA256 of the raw body, keyed with the app secret, in hex. */
export async function signBody(rawBody: string, appSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  return "sha256=" + Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True only when the delivery really came from Meta. Check it against the body exactly as received. */
export async function verifySignature(rawBody: string, header: string | null, appSecret: string | undefined): Promise<boolean> {
  if (!appSecret || !header) return false;
  return sameText(header.trim().toLowerCase(), await signBody(rawBody, appSecret));
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);

/** Meta sends milliseconds, but the dashboard's test sends seconds as a string. */
function toIso(ts: unknown, fallback: number): string {
  const n = typeof ts === "string" ? Number(ts) : typeof ts === "number" ? ts : NaN;
  if (!Number.isFinite(n) || n <= 0) return new Date(fallback).toISOString();
  return new Date(n < 1e12 ? n * 1000 : n).toISOString();
}

function attachmentsOf(message: Json): Attachment[] {
  const out: Attachment[] = list(message.attachments).flatMap((a) => {
    const at = obj(a);
    if (!at) return [];
    return [{ type: str(at.type) ?? "file", url: str(obj(at.payload)?.url) }];
  });
  // Something Instagram can't pass on (some stickers, GIFs, voice effects). Kept so the DM isn't lost.
  if (message.is_unsupported === true && !out.length) out.push({ type: "unsupported", url: null });
  return out;
}

/** One messaging event, or null for things that aren't a message (reads, reactions, deletions...). */
function messageFrom(event: unknown, channel: Channel, accountId: string, fallbackTime: number): MetaMessage | null {
  const e = obj(event);
  const message = obj(e?.message);
  if (!e || !message) return null;
  const mid = str(message.mid);
  if (!mid || message.is_deleted === true) return null;

  const sender = str(obj(e.sender)?.id);
  const recipient = str(obj(e.recipient)?.id);
  // Echoes are flagged; on Instagram the sender is also the business's own account.
  const out = message.is_echo === true || (!!sender && sender === accountId);
  const contactId = out ? recipient : sender;
  if (!contactId) return null;

  const text = typeof message.text === "string" && message.text ? message.text : null;
  const attachments = attachmentsOf(message);
  if (!text && !attachments.length) return null;

  return { channel, accountId, contactId, direction: out ? "out" : "in", mid, text, attachments, sentAt: toIso(e.timestamp, fallbackTime) };
}

/**
 * Every message in a delivery, in the order sent. Handles Instagram (object "instagram") and Facebook Page
 * (object "page") deliveries, messages under `messaging` and the `changes` shape the dashboard's Test button
 * uses, and leaves out repeats of the same message id.
 */
export function parseWebhook(body: unknown, now = Date.now()): MetaMessage[] {
  const root = obj(body);
  const channel: Channel | null = root?.object === "instagram" ? "ig" : root?.object === "page" ? "fb" : null;
  if (!root || !channel) return [];

  const found: MetaMessage[] = [];
  for (const entry of list(root.entry)) {
    const en = obj(entry);
    if (!en) continue;
    const accountId = str(en.id) ?? "";
    const events = [
      ...list(en.messaging),
      ...list(en.changes).flatMap((c) => {
        const change = obj(c);
        return change?.field === "messages" ? [change.value] : [];
      }),
    ];
    for (const event of events) {
      const m = messageFrom(event, channel, accountId, now);
      if (m) found.push(m);
    }
  }

  const seen = new Set<string>();
  return found
    .filter((m) => (seen.has(m.mid) ? false : (seen.add(m.mid), true)))
    .sort((a, b) => (a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : 0));
}

/** What a message says, for a list row or a notification: its text, or what was sent. */
export function previewOf(m: { text: string | null; attachments: Attachment[] }): string {
  if (m.text) return m.text;
  const a = m.attachments[0];
  if (!a) return "";
  const what: Record<string, string> = {
    image: "a photo",
    video: "a video",
    audio: "a voice note",
    file: "a file",
    sticker: "a sticker",
    story_mention: "a story mention",
    ig_story: "a story reply",
    story: "a story reply",
    ig_reel: "a reel",
    reel: "a reel",
    ig_post: "a post",
    post: "a post",
    share: "a post",
    unsupported: "something only Instagram can show",
  };
  return `Sent ${what[a.type] ?? "an attachment"}`;
}
