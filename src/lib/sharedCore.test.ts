import { describe, expect, it } from "vitest";
import { learnedDays, subjects, type SharedFile } from "./sharedCore";

const f = (name: string, body: string): SharedFile => ({ name, body, updated_at: "2026-12-19T00:00:00.000Z" });

const files = [
  f("trading.md", "# Trading\n\n## Where we are (19 Dec 2026)\n- Design only.\n\n## Next\n1. Rebuild the `range`.\n2. Check the run.\n\n## Waiting on David\n- Charts too?\n\n## Found lately\n- Two trades logged twice.\n\n## Full detail, only if needed\n`C:\\x.md`\n"),
  f("kash-motors.md", "# Kash Motors (Nestor)\r\n\r\n## Where we are (12 Dec 2026)\r\n- Live.\r\n\r\n## Next\r\n1. Headlight page,\r\n   once priced.\r\n"),
  f("boxing.md", "# Boxing\n\n## Next\n1. Book a session.\n"),
  f("daily/2026-12-18-claude.md", "- Trading: The calendar was wrong.\n- Kash motors: Headlights are confirmed.\n"),
  f("daily/2026-12-18-codex.md", "- Trading: Ratio was 2:1.\n- Note: this one has no subject.\n"),
  f("daily/2026-12-19-codex.md", "- Trading: The range moved."),
  f("daily/2026-12-20-claude.md", "\n"),
];

describe("the Claude + Codex page", () => {
  it("gives every subject its own section, in a fixed order, new ones last", () => {
    expect(subjects(files, "2026-12-18").map((s) => s.name)).toEqual(["Kash Motors", "Trading", "Boxing", "Everything else"]);
  });

  it("reads where we are, next and waiting, and leaves file paths out", () => {
    const t = subjects(files, null).find((s) => s.key === "trading")!;
    expect(t).toMatchObject({ asOf: "19 Dec 2026", now: ["Design only."], next: ["Rebuild the range.", "Check the run."], waiting: ["Charts too?"] });
    expect(t.more).toEqual([{ title: "Found lately", lines: ["Two trades logged twice."] }]);
  });

  it("copes with Windows line endings and a line that wraps", () => {
    expect(subjects(files, null).find((s) => s.key === "kash-motors")!.next).toEqual(["Headlight page, once priced."]);
  });

  it("puts each thing learned under its subject, and only for the day asked", () => {
    const t = (day: string) => subjects(files, day).find((s) => s.key === "trading")!.learned;
    expect(t("2026-12-18")).toEqual([
      { who: "Claude", text: "The calendar was wrong." },
      { who: "Codex", text: "Ratio was 2:1." },
    ]);
    expect(t("2026-12-19")).toEqual([{ who: "Codex", text: "The range moved." }]);
    expect(subjects(files, "2026-12-18").find((s) => s.key === "kash-motors")!.learned).toEqual([{ who: "Claude", text: "Headlights are confirmed." }]);
  });

  it("never drops a line that names no subject", () => {
    expect(subjects(files, "2026-12-18").find((s) => s.key === "other")!.learned).toEqual([{ who: "Codex", text: "Note: this one has no subject." }]);
    expect(subjects(files, "2026-12-19").some((s) => s.key === "other")).toBe(false);
  });

  it("lists the days something was learned, newest first", () => {
    expect(learnedDays(files)).toEqual(["2026-12-19", "2026-12-18"]);
  });
});
