import { describe, expect, it } from "vitest";
import { byDay, filterNotes, mergeBuildLog, mergeNotes, noteMarkdown, parseBuildLog, slug, taskCode, type Note } from "./notesCore";

const note = (id: string, patch: Partial<Note> = {}): Note => ({
  id,
  space_id: "career",
  section_id: null,
  project_id: null,
  part_id: null,
  task_id: null,
  author: "me",
  kind: "note",
  title: null,
  body: id,
  tidy: null,
  feeling: null,
  day: null,
  images: [],
  created_at: "2026-11-24T16:35:00.000Z",
  updated_at: "2026-11-24T16:35:00.000Z",
  deleted_at: null,
  ...patch,
});

describe("notes", () => {
  it("takes the server's copy, except for a note changed here that hasn't uploaded yet", () => {
    const local = [note("a", { body: "mine, not uploaded" }), note("b", { body: "old" })];
    const server = [note("a", { body: "server" }), note("b", { body: "new from the phone" }), note("c")];
    const merged = mergeNotes(local, server, new Set(["a"]));
    expect(merged.find((n) => n.id === "a")!.body).toBe("mine, not uploaded");
    expect(merged.find((n) => n.id === "b")!.body).toBe("new from the phone");
    expect(merged.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("keeps a delete from another device, so the note goes here too", () => {
    const merged = mergeNotes([note("a")], [note("a", { deleted_at: "2026-11-24T17:00:00.000Z" })], new Set());
    expect(merged[0].deleted_at).not.toBeNull();
  });

  it("filters by space, project, part, kind, author and pictures", () => {
    const notes = [
      note("s1", { kind: "session" }),
      note("d1", { kind: "decision", project_id: "aw", part_id: "p1" }),
      note("e1", { kind: "evidence", project_id: "aw", part_id: null, images: [{ path: "x", w: 1, h: 1 }] }),
      note("c1", { kind: "agent", author: "claude", space_id: "travinyx" }),
    ];
    expect(filterNotes(notes, { space: "career" }).map((n) => n.id)).toEqual(["s1", "d1", "e1"]);
    expect(filterNotes(notes, { project: "aw", part: "p1" }).map((n) => n.id)).toEqual(["d1"]);
    expect(filterNotes(notes, { project: "aw", part: null }).map((n) => n.id)).toEqual(["e1"]);
    expect(filterNotes(notes, { types: ["session", "decision"] }).map((n) => n.id)).toEqual(["s1", "d1"]);
    expect(filterNotes(notes, { author: "agents" }).map((n) => n.id)).toEqual(["c1"]);
    expect(filterNotes(notes, { withPictures: true }).map((n) => n.id)).toEqual(["e1"]);
  });

  it("filters a space down to a section and the sections inside it", () => {
    const notes = [
      note("top", { space_id: "trading" }),
      note("gold", { space_id: "trading", section_id: "gold" }),
      note("mine", { space_id: "trading", section_id: "mine" }),
      note("fx", { space_id: "trading", section_id: "fx" }),
    ];
    expect(filterNotes(notes, { space: "trading" }).map((n) => n.id)).toEqual(["top", "gold", "mine", "fx"]);
    expect(filterNotes(notes, { space: "trading", sections: ["gold", "mine"] }).map((n) => n.id)).toEqual(["gold", "mine"]);
    expect(filterNotes(notes, { space: "trading", sections: ["mine"] }).map((n) => n.id)).toEqual(["mine"]);
  });

  it("groups a feed into Today, Yesterday and dates, newest first", () => {
    const now = new Date("2026-11-24T20:00:00");
    const groups = byDay(
      [
        note("old", { created_at: new Date("2026-11-21T10:00:00").toISOString() }),
        note("y", { created_at: new Date("2026-11-23T22:40:00").toISOString() }),
        note("t1", { created_at: new Date("2026-11-24T09:00:00").toISOString() }),
        note("t2", { created_at: new Date("2026-11-24T17:10:00").toISOString() }),
      ],
      now,
    );
    expect(groups.map((g) => g.heading)).toEqual(["Today", "Yesterday", "Sat 21 Nov"]);
    expect(groups[0].notes.map((n) => n.id)).toEqual(["t2", "t1"]);
  });

  it("names a part's notes file from its title", () => {
    expect(slug("3. Build your own warehouse")).toBe("3-build-your-own-warehouse");
    expect(slug("5. Catch live updates (webhooks)")).toBe("5-catch-live-updates-webhooks");
  });

  it("writes a note as Markdown with your words and Claude's write-up kept apart", () => {
    const md = noteMarkdown(
      note("n", {
        kind: "session",
        feeling: "stuck",
        body: "got the repo made finally",
        tidy: "Made the GitHub repo (AW 0.2).",
        created_at: "2026-11-24T16:35:00.000Z",
      }),
      { partTitle: "0. Set up", taskTitle: "AW 0.2 Make the GitHub repo" },
    );
    expect(md).toContain("## Tue 24 Nov 2026, 4:35pm");
    expect(md).toContain("Session · 0. Set up · AW 0.2 Make the GitHub repo");
    expect(md).toContain("Feeling: stuck");
    expect(md).toContain("**David:** got the repo made finally");
    expect(md).toContain("**Claude's write-up:** Made the GitHub repo (AW 0.2).");
  });
});

describe("build log", () => {
  const log = ["# Log", "", "## AW 2.1 Looking around", "", "    my words", "", "## AW 2.3 Trying the API by hand", "", "    ", "", "## AW 2.4 Tables", ""].join("\n");
  const entry = (id: string, header: string, body = "it worked") => ({ id, header, body, images: [] as string[] });

  it("reads the step number off a task", () => {
    expect(taskCode("AW 2.3 Try the API by hand")).toBe("AW 2.3");
    expect(taskCode("MS 0.1 Run the setup script")).toBe("MS 0.1");
    expect(taskCode("Gym A: push")).toBeNull();
  });

  it("writes under the header with the same step number and leaves the rest alone", () => {
    const { text, added } = mergeBuildLog(log, [entry("n1", "AW 2.3 Try the API by hand", "got a 200\nthen page 2")]);
    expect(added).toBe(1);
    const lines = text.split("\n");
    const at = lines.indexOf("## AW 2.3 Trying the API by hand");
    const next = lines.indexOf("## AW 2.4 Tables");
    const section = lines.slice(at, next).join("\n");
    expect(section).toContain("<!-- planner:n1 -->");
    expect(section).toContain("    got a 200\n    then page 2");
    expect(text).toContain("## AW 2.1 Looking around\n\n    my words");
  });

  it("never writes the same note twice", () => {
    const once = mergeBuildLog(log, [entry("n1", "AW 2.3 x")]).text;
    const twice = mergeBuildLog(once, [entry("n1", "AW 2.3 x")]);
    expect(twice.added).toBe(0);
    expect(twice.text).toBe(once);
  });

  it("adds a header at the bottom when the task has none, with pictures above the words", () => {
    const { text } = mergeBuildLog(log, [{ id: "n2", header: "AW 3.1 Write the warehouse SQL", body: "done", images: ["screenshots/build/a.jpg"] }]);
    expect(text.endsWith("## AW 3.1 Write the warehouse SQL\n\n<!-- planner:n2 -->\n![picture 1](screenshots/build/a.jpg)\n\n    done\n<!-- /planner -->\n")).toBe(true);
  });
});

describe("reading the build log back", () => {
  const file = [
    "# AdventureWorks build log",
    "",
    "```",
    "## AW x.y <task name>",
    "```",
    "",
    "## AW 2.1 Looking around the ERP",
    "",
    "![ERP home page](screenshots/build/AW-2.1-erp-home.png)",
    "",
    "    On our home page it shows orders",
    "",
    "    Sales orders tab",
    "",
    "## AW 1.2 Drawing how the data moves",
    "    The data moves from",
    "            ERP data - api",
    "",
    "## AW 2.2 Empty one",
    "",
    "    ",
    "",
  ].join("\n");

  it("takes each numbered section with words or a picture, and skips empty ones and the template", () => {
    const got = parseBuildLog(file);
    expect(got.map((g) => g.code)).toEqual(["AW 2.1", "AW 1.2"]);
    expect(got[0].images).toEqual(["screenshots/build/AW-2.1-erp-home.png"]);
    expect(got[0].body).toBe("On our home page it shows orders\n\nSales orders tab");
    expect(got[1].body).toBe("The data moves from\n        ERP data - api");
  });

  it("leaves out what the planner wrote in, so nothing comes back twice", () => {
    const merged = mergeBuildLog(file, [{ id: "n9", header: "AW 2.1 x", body: "from my phone", images: [] }]).text;
    expect(merged).toContain("from my phone");
    expect(parseBuildLog(merged)[0].body).toBe("On our home page it shows orders\n\nSales orders tab");
  });
});
