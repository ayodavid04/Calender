import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseWebhook, previewOf, signBody, verifyChallenge, verifySignature } from "./webhook";

const SECRET = "test-app-secret";
const IG = "17841400000000001"; // the business's Instagram account
const PAGE = "100000000000001"; // the business's Facebook Page

describe("verifySignature", () => {
  const body = JSON.stringify({ object: "instagram", entry: [{ id: IG, time: 1, messaging: [] }] });
  const good = "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");

  it("signs the raw body the same way Node's own HMAC does", async () => {
    expect(await signBody(body, SECRET)).toBe(good);
  });

  it("accepts a delivery signed with the app secret", async () => {
    expect(await verifySignature(body, good, SECRET)).toBe(true);
    expect(await verifySignature(body, good.toUpperCase().replace("SHA256=", "sha256="), SECRET)).toBe(true);
  });

  it("turns away a changed body, the wrong secret, or a missing or malformed header", async () => {
    expect(await verifySignature(body.replace("1", "2"), good, SECRET)).toBe(false);
    expect(await verifySignature(body, good, "another-secret")).toBe(false);
    expect(await verifySignature(body, null, SECRET)).toBe(false);
    expect(await verifySignature(body, good.slice("sha256=".length), SECRET)).toBe(false);
    expect(await verifySignature(body, "sha1=" + createHmac("sha1", SECRET).update(body).digest("hex"), SECRET)).toBe(false);
  });

  it("turns everything away when no secret is set", async () => {
    expect(await verifySignature(body, good, undefined)).toBe(false);
    expect(await verifySignature(body, good, "")).toBe(false);
  });

  it("checks the body exactly as sent, unicode included", async () => {
    const raw = '{"object":"page","entry":[{"messaging":[{"message":{"text":"\\u00a3500 ok? \\ud83d\\ude4f"}}]}]}';
    const sig = "sha256=" + createHmac("sha256", SECRET).update(raw).digest("hex");
    expect(await verifySignature(raw, sig, SECRET)).toBe(true);
    expect(await verifySignature(JSON.stringify(JSON.parse(raw)), sig, SECRET)).toBe(false);
  });
});

describe("verifyChallenge", () => {
  const params = (p: Record<string, string>) => new URLSearchParams(p);

  it("hands back the challenge when the token matches", () => {
    expect(verifyChallenge(params({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "1158201444" }), "tok")).toBe("1158201444");
  });

  it("refuses a wrong token, a missing token, another mode, or no token set on our side", () => {
    expect(verifyChallenge(params({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "1" }), "tok")).toBeNull();
    expect(verifyChallenge(params({ "hub.mode": "subscribe", "hub.challenge": "1" }), "tok")).toBeNull();
    expect(verifyChallenge(params({ "hub.mode": "unsubscribe", "hub.verify_token": "tok", "hub.challenge": "1" }), "tok")).toBeNull();
    expect(verifyChallenge(params({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "1" }), undefined)).toBeNull();
    expect(verifyChallenge(params({ "hub.mode": "subscribe", "hub.verify_token": "tok" }), "tok")).toBeNull();
  });
});

const igDelivery = (...messaging: object[]) => ({ object: "instagram", entry: [{ id: IG, time: 1761998400000, messaging }] });
const pageDelivery = (...messaging: object[]) => ({ object: "page", entry: [{ id: PAGE, time: 1761998400000, messaging }] });

describe("parseWebhook: Instagram", () => {
  it("reads an incoming DM", () => {
    const got = parseWebhook(
      igDelivery({ sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1761998400123, message: { mid: "aWdfZAG1", text: "How much for a website?" } }),
    );
    expect(got).toEqual([
      {
        channel: "ig",
        accountId: IG,
        contactId: "IGSID-1",
        direction: "in",
        mid: "aWdfZAG1",
        text: "How much for a website?",
        attachments: [],
        sentAt: "2025-11-01T12:00:00.123Z",
      },
    ]);
  });

  it("files an echo (sent from the Instagram app) as outgoing, under the person it went to", () => {
    const [m] = parseWebhook(
      igDelivery({ sender: { id: IG }, recipient: { id: "IGSID-1" }, timestamp: 1761998460000, message: { mid: "aWdfZAG2", text: "Hi! Around £500", is_echo: true } }),
    );
    expect(m).toMatchObject({ direction: "out", contactId: "IGSID-1", text: "Hi! Around £500" });
  });

  it("treats a message from the business's own account as outgoing even without the echo flag", () => {
    const [m] = parseWebhook(igDelivery({ sender: { id: IG }, recipient: { id: "IGSID-1" }, timestamp: 1, message: { mid: "m", text: "x" } }));
    expect(m).toMatchObject({ direction: "out", contactId: "IGSID-1" });
  });

  it("keeps photos and story mentions with their links", () => {
    const [m] = parseWebhook(
      igDelivery({
        sender: { id: "IGSID-1" },
        recipient: { id: IG },
        timestamp: 1,
        message: {
          mid: "m-photo",
          attachments: [
            { type: "image", payload: { url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1" } },
            { type: "story_mention", payload: { url: "https://lookaside.fbsbx.com/story" } },
          ],
        },
      }),
    );
    expect(m.text).toBeNull();
    expect(m.attachments).toEqual([
      { type: "image", url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1" },
      { type: "story_mention", url: "https://lookaside.fbsbx.com/story" },
    ]);
    expect(previewOf(m)).toBe("Sent a photo");
  });

  it("keeps a message Instagram can't pass on, so it isn't lost", () => {
    const [m] = parseWebhook(igDelivery({ sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1, message: { mid: "m-x", is_unsupported: true } }));
    expect(m.attachments).toEqual([{ type: "unsupported", url: null }]);
    expect(previewOf(m)).toBe("Sent something only Instagram can show");
  });

  it("skips deletions, reads, reactions and anything without a message id", () => {
    const got = parseWebhook(
      igDelivery(
        { sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1, message: { mid: "m-del", is_deleted: true } },
        { sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1, read: { mid: "m-1" } },
        { sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1, reaction: { mid: "m-1", action: "react", reaction: "love" } },
        { sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1, message: { text: "no id" } },
        { sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp: 1, message: { mid: "m-empty" } },
      ),
    );
    expect(got).toEqual([]);
  });

  it("reads the dashboard's Test button, which uses the changes shape and a timestamp in seconds", () => {
    const got = parseWebhook({
      object: "instagram",
      entry: [
        {
          id: "0",
          time: 1761998400,
          changes: [
            { field: "messages", value: { sender: { id: "12334" }, recipient: { id: "23245" }, timestamp: "1527459824", message: { mid: "random_mid", text: "random_text" } } },
            { field: "comments", value: { id: "c1", text: "nice" } },
          ],
        },
      ],
    });
    expect(got).toEqual([
      { channel: "ig", accountId: "0", contactId: "12334", direction: "in", mid: "random_mid", text: "random_text", attachments: [], sentAt: "2018-05-27T22:23:44.000Z" },
    ]);
  });
});

describe("parseWebhook: Facebook Page (Messenger)", () => {
  it("reads an incoming message", () => {
    const [m] = parseWebhook(
      pageDelivery({ sender: { id: "PSID-9" }, recipient: { id: PAGE }, timestamp: 1761998400000, message: { mid: "m_AbC", text: "Are you free Tuesday?" } }),
    );
    expect(m).toMatchObject({ channel: "fb", accountId: PAGE, contactId: "PSID-9", direction: "in", mid: "m_AbC", text: "Are you free Tuesday?" });
  });

  it("files a message_echoes delivery (sent from Business Suite) as outgoing", () => {
    const [m] = parseWebhook(
      pageDelivery({
        sender: { id: PAGE },
        recipient: { id: "PSID-9" },
        timestamp: 1761998500000,
        message: { mid: "m_echo", text: "Yes, 2pm?", is_echo: true, app_id: 26390203743090 },
      }),
    );
    expect(m).toMatchObject({ channel: "fb", direction: "out", contactId: "PSID-9", mid: "m_echo" });
  });

  it("keeps a sticker without a link", () => {
    const [m] = parseWebhook(
      pageDelivery({ sender: { id: "PSID-9" }, recipient: { id: PAGE }, timestamp: 1, message: { mid: "m_st", attachments: [{ type: "sticker", payload: { sticker_id: 369239263222822 } }] } }),
    );
    expect(m.attachments).toEqual([{ type: "sticker", url: null }]);
  });
});

describe("parseWebhook: duplicates, order and junk", () => {
  const msg = (mid: string, timestamp: number, text = "hi") => ({ sender: { id: "IGSID-1" }, recipient: { id: IG }, timestamp, message: { mid, text } });

  it("returns a message once even when Meta repeats it in one delivery", () => {
    const got = parseWebhook({
      object: "instagram",
      entry: [
        { id: IG, time: 1, messaging: [msg("dup", 1000), msg("dup", 1000)] },
        { id: IG, time: 2, messaging: [msg("dup", 1000)] },
      ],
    });
    expect(got.map((m) => m.mid)).toEqual(["dup"]);
  });

  it("puts messages in the order they were sent, across entries", () => {
    const got = parseWebhook({ object: "instagram", entry: [{ id: IG, time: 2, messaging: [msg("b", 2000)] }, { id: IG, time: 1, messaging: [msg("a", 1000)] }] });
    expect(got.map((m) => m.mid)).toEqual(["a", "b"]);
  });

  it("ignores other objects and anything that isn't a delivery", () => {
    expect(parseWebhook({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [] }] })).toEqual([]);
    expect(parseWebhook({ object: "user", entry: [] })).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
    expect(parseWebhook("hello")).toEqual([]);
    expect(parseWebhook({ object: "page", entry: "nope" })).toEqual([]);
    expect(parseWebhook({ object: "page", entry: [null, 5, { messaging: [null, "x"] }] })).toEqual([]);
  });

  it("uses the time it arrived when Meta leaves the timestamp out", () => {
    const [m] = parseWebhook(igDelivery({ sender: { id: "IGSID-1" }, recipient: { id: IG }, message: { mid: "no-ts", text: "hi" } }), Date.UTC(2026, 10, 1, 9));
    expect(m.sentAt).toBe("2026-11-01T09:00:00.000Z");
  });
});
