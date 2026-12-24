import type { CueNote } from "../api/types";
import type { Crossing } from "../roads/crossings";
import { isAdded, type AddedCue, type CueDrafts } from "./cueDrafts";

/** A cue that could be added at a crossing. */
export type RailCue = Omit<AddedCue, "do"> & { id: string };

// "Turn right onto Railroad Ave" says nothing about tracks.
const ABOUT_RAILS = /\b(rails?|railroad|railway|trains?|trams?|streetcar|tracks|rr|rxr)\b(?!\s+(st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|way|pl|place|ct|court|ter|terrace|trail|path|bed)\b)/i;
const SAME_CROSSING_M = 250; // people warn early
const ANY_WARNING_M = 60;

const covers = (cue: { text: string; type: string; at_m: number }, at_m: number) => {
  const away = Math.abs(cue.at_m - at_m);
  return (away <= SAME_CROSSING_M && ABOUT_RAILS.test(cue.text)) || (away <= ANY_WARNING_M && cue.type === "Danger");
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
      text: diagonal ? "Diagonal railroad tracks!" : "Railroad tracks",
      type: "Danger",
    }));
}
