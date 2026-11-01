import { describe, expect, it } from "vitest";
import { clientDraft, filterThreads, fmtWhen, followUpDraft, replyLink, threadName, type Thread } from "./inboxView";
import type { Client, List } from "./types";

const thread = (patch: Partial<Thread> = {}): Thread => ({
  id: "t1",
  channel: "ig",
  account_id: "IG",
  external_user_id: "IGSID-1",
  name: null,
  username: null,
  status: "new",
  client_id: null,
  last_message_at: "2026-11-01T12:00:00.000Z",
  last_direction: "in",
  last_text: "How much for a site?",
  ...patch,
});

describe("threadName", () => {
  it("uses the linked client, then their name, then their @, then the app it came from", () => {
    const clients = [{ id: "c1", business: "Gaz Barbers", name: "Gaz" } as Client];
    expect(threadName(thread({ client_id: "c1", name: "Gary" }), clients)).toBe("Gaz Barbers");
    expect(threadName(thread({ name: "Gary", username: "gazcuts" }))).toBe("Gary");
    expect(threadName(thread({ username: "gazcuts" }))).toBe("@gazcuts");
    expect(threadName(thread({ channel: "fb" }))).toBe("Messenger user");
  });
});

describe("replyLink", () => {
  it("opens the Instagram chat with them when their @ is known, else the Instagram inbox", () => {
    expect(replyLink(thread({ username: "gaz.cuts" }))).toBe("https://ig.me/m/gaz.cuts");
    expect(replyLink(thread())).toBe("https://www.instagram.com/direct/inbox/");
  });

  it("opens the Page's inbox in Business Suite for Messenger", () => {
    expect(replyLink(thread({ channel: "fb", account_id: "PAGE", external_user_id: "PSID" }))).toBe(
      "https://business.facebook.com/latest/inbox/all?asset_id=PAGE&selected_item_id=PSID&thread_type=FB_MESSAGE",
    );
  });
});

describe("filterThreads", () => {
  const ts = [
    thread({ id: "old", last_message_at: "2026-10-01T00:00:00Z" }),
    thread({ id: "replied", status: "replied", last_direction: "out", last_message_at: "2026-11-01T09:00:00Z" }),
    thread({ id: "lead", status: "lead", last_message_at: "2026-11-01T10:00:00Z" }),
    thread({ id: "archived", status: "archived", last_message_at: "2026-11-01T11:00:00Z" }),
  ];
  const ids = (f: Parameters<typeof filterThreads>[1]) => filterThreads(ts, f).map((t) => t.id);

  it("shows newest first and keeps archived ones out of the main list", () => {
    expect(ids("all")).toEqual(["lead", "replied", "old"]);
  });

  it("waiting means they wrote last and it isn't archived", () => {
    expect(ids("waiting")).toEqual(["lead", "old"]);
  });

  it("has its own lists for leads and archived", () => {
    expect(ids("leads")).toEqual(["lead"]);
    expect(ids("archived")).toEqual(["archived"]);
  });
});

describe("followUpDraft and clientDraft", () => {
  const lists = [{ id: "trav", name: "Travinyx" } as List, { id: "p", name: "Personal" } as List];

  it("makes a Travinyx task with what they said and links back to the chat", () => {
    const d = followUpDraft(thread({ username: "gazcuts" }), "Gaz", lists, "https://davids-planner.vercel.app");
    expect(d).toMatchObject({ title: "Reply to Gaz (Instagram)", listId: "trav", duration: 15 });
    expect(d.notes).toContain('They said: "How much for a site?"');
    expect(d.notes).toContain("https://davids-planner.vercel.app/?dm=t1");
    expect(d.notes).toContain("https://ig.me/m/gazcuts");
  });

  it("starts them as a lead with where they came from", () => {
    const d = clientDraft(thread({ username: "gazcuts", name: "Gaz" }), "Hi, saw your reel", "2026-10-31T13:27:00Z");
    expect(d).toEqual({ name: "Gaz", business: "", stage: "lead", notes: 'Messaged on Instagram (@gazcuts) on 31 Oct 2026: "Hi, saw your reel"' });
  });
});

describe("fmtWhen", () => {
  const now = new Date(2026, 10, 1, 15, 0);
  it("gives the time today, Yesterday, the weekday this week, then the date", () => {
    expect(fmtWhen(new Date(2026, 10, 1, 9, 5).toISOString(), now)).toBe("09:05");
    expect(fmtWhen(new Date(2026, 9, 31, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(fmtWhen(new Date(2026, 9, 28, 12, 0).toISOString(), now)).toBe("Wed");
    expect(fmtWhen(new Date(2026, 9, 3, 12, 0).toISOString(), now)).toBe("3 Oct");
    expect(fmtWhen(new Date(2025, 9, 3, 12, 0).toISOString(), now)).toBe("3 Oct 2025");
  });
});
