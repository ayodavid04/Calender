import { after } from "next/server";
import { parseWebhook, verifyChallenge, verifySignature } from "@/server/meta/webhook";
import { storeMessages } from "@/server/meta/store";

// Instagram and Messenger DMs to Travinyx. The callback URL saved in the Meta app dashboard.

/** Meta checks the URL is ours before it sends anything: echo the challenge when the token matches. */
export function GET(req: Request) {
  const challenge = verifyChallenge(new URL(req.url).searchParams, process.env.META_VERIFY_TOKEN);
  if (challenge === null) return new Response("Not allowed", { status: 403 });
  return new Response(challenge, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

/**
 * A delivery. Anything not signed with our app secret is turned away. Everything signed gets a 200 straight
 * away and is stored after the reply: Meta retries slow or failed deliveries and turns the webhook off if
 * they keep failing, and a repeat is harmless because messages are stored once per id.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET))) {
    return new Response("Bad signature", { status: 401 });
  }

  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // Signed but not JSON: nothing to store.
  }
  const messages = parseWebhook(body);
  if (messages.length) {
    after(() => storeMessages(messages).catch((e) => console.error("inbox: store failed", (e as Error).message)));
  }
  return new Response("EVENT_RECEIVED", { headers: { "Cache-Control": "no-store" } });
}
