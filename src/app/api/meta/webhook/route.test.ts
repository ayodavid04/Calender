import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const later: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => later.push(fn) }));
const storeMessages = vi.fn(async () => ({ stored: 1, pushed: 1 }));
vi.mock("@/server/meta/store", () => ({ storeMessages }));

const { GET, POST } = await import("./route");

const URL_BASE = "https://davids-planner.vercel.app/api/meta/webhook";

const signed = (body: string, secret = "app-secret") =>
  new Request(URL_BASE, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") },
  });

describe("GET /api/meta/webhook (Meta's verify step)", () => {
  beforeEach(() => vi.stubEnv("META_VERIFY_TOKEN", "my-verify-token"));
  afterEach(() => vi.unstubAllEnvs());

  it("answers with the challenge, as plain text, when the token matches", async () => {
    const res = GET(new Request(`${URL_BASE}?hub.mode=subscribe&hub.verify_token=my-verify-token&hub.challenge=1158201444`));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("1158201444");
  });

  it("refuses a wrong token", async () => {
    const res = GET(new Request(`${URL_BASE}?hub.mode=subscribe&hub.verify_token=guess&hub.challenge=1`));
    expect(res.status).toBe(403);
  });

  it("refuses everything until a token is set", () => {
    vi.stubEnv("META_VERIFY_TOKEN", "");
    expect(GET(new Request(`${URL_BASE}?hub.mode=subscribe&hub.verify_token=&hub.challenge=1`)).status).toBe(403);
  });
});

describe("POST /api/meta/webhook", () => {
  beforeEach(() => {
    vi.stubEnv("META_APP_SECRET", "app-secret");
    later.length = 0;
    storeMessages.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  const dm = JSON.stringify({
    object: "instagram",
    entry: [{ id: "IG", time: 1, messaging: [{ sender: { id: "IGSID-1" }, recipient: { id: "IG" }, timestamp: 1761998400000, message: { mid: "m1", text: "hi" } }] }],
  });

  it("says 200 straight away and stores the message after replying", async () => {
    const res = await POST(signed(dm));
    expect(res.status).toBe(200);
    expect(storeMessages).not.toHaveBeenCalled();
    expect(later).toHaveLength(1);
    await later[0]();
    expect(storeMessages).toHaveBeenCalledWith([expect.objectContaining({ channel: "ig", mid: "m1", text: "hi", direction: "in" })]);
  });

  it("turns away a delivery not signed with our app secret", async () => {
    expect((await POST(signed(dm, "someone-else"))).status).toBe(401);
    expect((await POST(new Request(URL_BASE, { method: "POST", body: dm }))).status).toBe(401);
    expect(later).toHaveLength(0);
  });

  it("says 200 to signed deliveries with nothing to store", async () => {
    const read = JSON.stringify({ object: "page", entry: [{ id: "P", time: 1, messaging: [{ sender: { id: "X" }, recipient: { id: "P" }, read: { watermark: 1 } }] }] });
    expect((await POST(signed(read))).status).toBe(200);
    expect((await POST(signed("not json"))).status).toBe(200);
    expect(later).toHaveLength(0);
  });
});
