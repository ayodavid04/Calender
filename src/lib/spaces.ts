/**
 * Sections inside a space (Travinyx > Leads, Trading > Gold > Claude's calls). Two levels at most.
 * A place is "list:<space id>" for the whole space or "list:<space id>/<section id>" for one section.
 */
import type { List, Section } from "./types";

export const sectionsOf = (l: List | undefined): Section[] => l?.sections ?? [];

/** The sections straight under `parentId` (null = the top of the space), in the order they were added. */
export const childrenOf = (l: List | undefined, parentId: string | null): Section[] =>
  sectionsOf(l).filter((s) => (s.parentId ?? null) === parentId);

export const findSection = (l: List | undefined, id: string | null | undefined): Section | undefined =>
  id ? sectionsOf(l).find((s) => s.id === id) : undefined;

/** From the top section down to this one. Empty for the space itself or a section that's gone. */
export function sectionPath(l: List | undefined, id: string | null | undefined): Section[] {
  const out: Section[] = [];
  let at = findSection(l, id);
  while (at && out.length < 5) {
    out.unshift(at);
    at = findSection(l, at.parentId);
  }
  return out;
}

/** This section and every section inside it: the notes shown when you open it. */
export function withInside(l: List | undefined, id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) out.push(...childrenOf(l, out[i]).map((s) => s.id));
  return out;
}

/**
 * Which section's children make up the chips across the top: the section you're in if it has sections inside,
 * otherwise the one it sits in (so you can hop between Claude's calls, My calls and Live).
 */
export function chipParent(l: List | undefined, id: string | null): string | null {
  if (!id || !findSection(l, id)) return null;
  if (childrenOf(l, id).length) return id;
  return findSection(l, id)?.parentId ?? null;
}

/** "list:abc/def" to { listId: "abc", sectionId: "def" }. */
export function parseSpacePlace(place: string): { listId: string; sectionId: string | null } {
  const [listId, sectionId] = place.slice(5).split("/");
  return { listId, sectionId: sectionId || null };
}

export const spacePlace = (listId: string, sectionId?: string | null) => (sectionId ? `list:${listId}/${sectionId}` : `list:${listId}`) as `list:${string}`;

/** "Gold › Claude's calls": where a note sits, leaving out the part of the path you're already in. */
export function sectionLabel(l: List | undefined, id: string | null | undefined, here: string | null = null): string | null {
  const path = sectionPath(l, id);
  const cut = here ? path.findIndex((s) => s.id === here) : -1;
  const rest = path.slice(cut + 1);
  return rest.length ? rest.map((s) => s.name).join(" › ") : null;
}

/** Take a section out, with the ones inside it. Notes in them stay in the space. */
export function removeSection(sections: Section[], id: string): Section[] {
  const gone = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of sections) {
      if (s.parentId && gone.has(s.parentId) && !gone.has(s.id)) {
        gone.add(s.id);
        grew = true;
      }
    }
  }
  return sections.filter((s) => !gone.has(s.id));
}

/** Sections in the order they show: each top section followed by the ones inside it. */
export function flatSections(sections: Section[]): { section: Section; depth: number }[] {
  const top = sections.filter((s) => !s.parentId || !sections.some((p) => p.id === s.parentId));
  return top.flatMap((s) => [{ section: s, depth: 0 }, ...sections.filter((c) => c.parentId === s.id).map((c) => ({ section: c, depth: 1 }))]);
}
