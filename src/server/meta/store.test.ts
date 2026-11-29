import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MetaMessage } from "./webhook";

const sendToUser = vi.fn<(...args: unknown[]) => Promise<{ devices: number; sent: number }>>(async () => ({ devices: 1, sent: 1 }));
vi.mock("../send", () => ({ sendToUser }));
vi.mock("../cloud", () => ({ svc: async () => null }));

const { storeMessages } = await import("./store");
type InboxDb = NonNullable<Parameters<typeof storeMessages>[1]>;

const msg = (patch: Partial<MetaMessage> = {}): MetaMessage => ({
  channel: "ig",
  accountId: "IG",
  contactId: "IGSID-1",
  direction: "in",
  mid: "m1",
  text: "How much for a website?",
  attachments: [],
  sentAt: "2026-11-01T12:00:00.000Z",
  ...patch,
});

/** Stands in for the planner API: remembers which message ids it has seen, like the unique (user_id, mid). */
function fakeDb(thread: { name: string | null; username: string | null } = { name: null, username: null }) {
  const seen = new Set<string>();
  const updates: object[] = [];
  const db: InboxDb = {
    onlyUser: async () => "david",
    receive: async (args) => {
      const mid = args.mid as string;
      const inserted = !seen.has(mid);
      seen.add(mid);
      return { thread_id: "t1", inserted, client_id: null, ...thread };
    },
    setName: async (_id, name, username) => void updates.push({ name, username }),
  };
  return { db, updates };
}

describe("storeMessages", () => {
  beforeEach(() => {
    vi.stubEnv("INBOX_USER_ID", "david");
    vi.stubEnv("META_PAGE_TOKEN", "");
    sendToUser.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("pushes a new incoming DM with who it's from and what it says, opening that thread", async () => {
    const { db } = fakeDb({ name: "Gaz Smith", username: "gazcuts" });
    expect(await storeMessages([msg()], db)).toEqual({ stored: 1, pushed: 1 });
    expect(sendToUser).toHaveBeenCalledWith("david", { title: "New DM from Gaz Smith", body: "How much for a website?", url: "/?dm=t1", tag: "dm:t1" });
  });

  it("stores a repeat delivery once and doesn't push it again", async () => {
    const { db } = fakeDb({ name: "Gaz", username: null });
    await storeMessages([msg()], db);
    expect(await storeMessages([msg()], db)).toEqual({ stored: 0, pushed: 0 });
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });

  it("stores echoes without pushing", async () => {
    const { db } = fakeDb({ name: "Gaz", username: null });
    expect(await storeMessages([msg({ direction: "out", mid: "e1" })], db)).toEqual({ stored: 1, pushed: 0 });
    expect(sendToUser).not.toHaveBeenCalled();
  });

  it("looks the sender up once when the thread has no name yet, and saves it", async () => {
    vi.stubEnv("META_PAGE_TOKEN", "page-token");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ name: "Gaz Smith", username: "gazcuts" })));
    vi.stubGlobal("fetch", fetchMock);
    const { db, updates } = fakeDb();
    await storeMessages([msg()], db);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe("https://graph.facebook.com/v26.0/IGSID-1?fields=name,username");
    expect(updates).toEqual([{ name: "Gaz Smith", username: "gazcuts" }]);
    expect(sendToUser.mock.calls[0][1]).toMatchObject({ title: "New DM from Gaz Smith" });
  });

  it("still pushes when there's no name to be had", async () => {
    const { db } = fakeDb();
    await storeMessages([msg({ channel: "fb", attachments: [{ type: "image", url: "https://x" }], text: null })], db);
    expect(sendToUser.mock.calls[0][1]).toMatchObject({ title: "New DM from someone on Messenger", body: "Sent a photo" });
  });
});
