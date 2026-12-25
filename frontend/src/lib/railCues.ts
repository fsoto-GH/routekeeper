import type { CueNote } from "../api/types";
import type { Crossing } from "../roads/crossings";
import { isAdded, type AddedCue, type CueDrafts } from "./cueDrafts";

/** A cue that could be added at a crossing. */
export type RailCue = Omit<AddedCue, "do"> & { id: string };

// "Turn right onto Railroad Ave" says nothing about tracks.
const ABOUT_RAILS = /\b(rails?|railroad|railway|trains?|trams?|streetcar|tracks|rr|rxr)\b(?!\s+(st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|way|pl|place|ct|court|ter|terrace|trail|path|bed)\b)/i;
export const SAME_CROSSING_M = 250; // people warn early
export const ANY_WARNING_M = 60;
export const TRACKS = "Railroad tracks";
export const TRACKS_DIAGONAL = "Diagonal railroad tracks!";

export const aboutRails = (text: string) => ABOUT_RAILS.test(text);

/** Whether a cue warns about the crossing at a distance. */
export const covers = (cue: { text: string; type: string; at_m: number }, at_m: number) => {
  const away = Math.abs(cue.at_m - at_m);
  return (away <= SAME_CROSSING_M && aboutRails(cue.text)) || (away <= ANY_WARNING_M && cue.type === "Danger");
};

const idAt = (at_m: number) => `rail-${Math.round(at_m)}`;

/** The crossings that no cue warns about, neither on the copy nor among the ones to be added. */
export function missingCrossings(crossings: Crossing[], cues: CueNote[], drafts: CueDrafts): RailCue[] {
  const gone = new Set(Object.entries(drafts).filter(([, d]) => d.do === "remove").map(([id]) => id));
  const known = [...cues.filter((c) => !gone.has(c.id)), ...Object.values(drafts).filter(isAdded)];
  return crossings
    .filter(({ at_m }) => !drafts[idAt(at_m)] && !known.some((c) => covers(c, at_m)))
    .map(({ at_m, at: [lat, lon], diagonal }) => ({
      id: idAt(at_m),
      at_m, lat, lon,
      text: diagonal ? TRACKS_DIAGONAL : TRACKS,
      type: "Danger",
    }));
}

const MB_PER_M = 9 / 400_000; // measured on a 400 km route

export const findText = (length_m: number) =>
  `Finds where the map has tracks across the route, and lists the places without a warning. This loads about ${Math.ceil(length_m * MB_PER_M)} MB.`;

/** When there is nothing left to add. */
export function nothingText(all: number, have: string): string {
  if (!all) return "The map has no tracks that the route crosses at road level.";
  return all === 1 ? `The one crossing on the map has ${have}.` : `All ${all} crossings on the map have ${have}.`;
}
