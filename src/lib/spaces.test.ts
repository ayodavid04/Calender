import { describe, expect, it } from "vitest";
import { chipParent, childrenOf, flatSections, parseSpacePlace, removeSection, sectionLabel, sectionPath, spacePlace, withInside } from "./spaces";
import type { List } from "./types";

const trading: List = {
  id: "t",
  name: "Trading",
  color: "#c4622d",
  folderId: null,
  order: 2,
  sections: [
    { id: "gold", name: "Gold" },
    { id: "claude", name: "Claude's calls", parentId: "gold" },
    { id: "mine", name: "My calls", parentId: "gold" },
    { id: "live", name: "Live and changes", parentId: "gold" },
    { id: "fx", name: "FX" },
  ],
};

describe("sections in a space", () => {
  it("finds the children of the top and of a section", () => {
    expect(childrenOf(trading, null).map((s) => s.id)).toEqual(["gold", "fx"]);
    expect(childrenOf(trading, "gold").map((s) => s.id)).toEqual(["claude", "mine", "live"]);
    expect(childrenOf({ ...trading, sections: undefined }, null)).toEqual([]);
  });

  it("walks the path down to a section", () => {
    expect(sectionPath(trading, "mine").map((s) => s.name)).toEqual(["Gold", "My calls"]);
    expect(sectionPath(trading, null)).toEqual([]);
    expect(sectionPath(trading, "gone")).toEqual([]);
  });

  it("opening a section takes in the sections inside it", () => {
    expect(withInside(trading, "gold")).toEqual(["gold", "claude", "mine", "live"]);
    expect(withInside(trading, "claude")).toEqual(["claude"]);
  });

  it("chips show the section's own sections, or its neighbours when it has none", () => {
    expect(chipParent(trading, null)).toBeNull();
    expect(chipParent(trading, "gold")).toBe("gold");
    expect(chipParent(trading, "mine")).toBe("gold");
    expect(chipParent(trading, "fx")).toBeNull();
    expect(chipParent(trading, "gone")).toBeNull();
  });

  it("reads and writes places", () => {
    expect(parseSpacePlace("list:t")).toEqual({ listId: "t", sectionId: null });
    expect(parseSpacePlace("list:t/mine")).toEqual({ listId: "t", sectionId: "mine" });
    expect(spacePlace("t")).toBe("list:t");
    expect(spacePlace("t", "mine")).toBe("list:t/mine");
  });

  it("labels a note's section relative to where you are", () => {
    expect(sectionLabel(trading, "mine")).toBe("Gold › My calls");
    expect(sectionLabel(trading, "mine", "gold")).toBe("My calls");
    expect(sectionLabel(trading, "mine", "mine")).toBeNull();
    expect(sectionLabel(trading, null)).toBeNull();
  });

  it("removing a section takes its sections with it", () => {
    expect(removeSection(trading.sections!, "gold").map((s) => s.id)).toEqual(["fx"]);
    expect(removeSection(trading.sections!, "mine").map((s) => s.id)).toEqual(["gold", "claude", "live", "fx"]);
  });

  it("lists sections in showing order", () => {
    expect(flatSections(trading.sections!).map((x) => `${x.depth}:${x.section.id}`)).toEqual(["0:gold", "1:claude", "1:mine", "1:live", "0:fx"]);
  });
});
