import type { CueEdit, CueNote } from "../api/types";

/** A cue that is not on the copy yet. */
export type AddedCue = { do: "add" } & Omit<CueNote, "id">;

/**
 * What the visitor decided about a cue. All but "keep" are saved to the copy.
 * "keep" is a note to themselves: it stays as it is, and a new cue is ticked off.
 */
export type CueDraft = { do: "keep" } | { do: "remove" } | { do: "edit"; text: string; type: string; ticked?: boolean } | AddedCue;
/** By cue id. A cue that is changed on RideWithGPS gets another id. An added cue has one of our own. */
export type CueDrafts = Readonly<Record<string, CueDraft>>;

const KEY = "routekeeper.cues";
const MOST = 10;

type Saved = [copyId: string, drafts: CueDrafts];

function isDraft(d: unknown): d is CueDraft {
  if (typeof d !== "object" || d === null) return false;
  const { do: what, text, type, at_m, lat, lon } = d as Record<string, unknown>;
  if (what === "keep" || what === "remove") return true;
  if (typeof text !== "string" || typeof type !== "string") return false;
  return what === "edit" || (what === "add" && [at_m, lat, lon].every(Number.isFinite));
}

export const isAdded = (d: CueDraft): d is AddedCue => d.do === "add";

const isSaved = (s: unknown): s is Saved =>
  Array.isArray(s) && typeof s[0] === "string" && typeof s[1] === "object" && s[1] !== null && Object.values(s[1] as object).every(isDraft);

function all(): Saved[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isSaved) : [];
  } catch {
    return [];
  }
}

export const draftsOf = (copyId: string): CueDrafts => all().find(([id]) => id === copyId)?.[1] ?? {};

/** Kept in this browser, so leaving the page loses nothing. */
export function keepDrafts(copyId: string, drafts: CueDrafts): void {
  try {
    const others = all().filter(([id]) => id !== copyId);
    const next: Saved[] = Object.keys(drafts).length ? [[copyId, drafts], ...others] : others;
    localStorage.setItem(KEY, JSON.stringify(next.slice(0, MOST)));
  } catch {
    // Not remembered. They are still on the page.
  }
}

/** The drafts that change something on the copy. */
export const editsOf = (drafts: CueDrafts): CueEdit[] =>
  Object.entries(drafts).flatMap(([id, d]): CueEdit[] => {
    if (d.do === "edit") return [{ id, action: "edit", text: d.text, type: d.type }];
    if (d.do === "remove") return [{ id, action: "remove" }];
    return d.do === "add" ? [{ action: "add", at_m: d.at_m, lat: d.lat, lon: d.lon, text: d.text, type: d.type }] : [];
  });
