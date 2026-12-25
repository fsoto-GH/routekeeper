import type { Comparison, Difference, LatLon } from "../api/types";
import type { Crossing } from "../roads/crossings";
import { CONTROL, NUMBERED } from "./controlCues";
import { lineLength, metresBetween, stretchOf } from "./geo";
import { placeAt } from "./onRoute";
import { aboutRails, ANY_WARNING_M, covers, SAME_CROSSING_M, TRACKS, TRACKS_DIAGONAL } from "./railCues";

/** The line that the copy will have, close enough to find places on it. */
export interface NewLine {
  track: LatLon[];
  length_m: number;
  /** Where a place on the route comes on the new line. Null when it is not on it any more. */
  place: (route_m: number) => number | null;
}

export function newLine({ track, length_m }: Comparison["route"], chosen: Difference[]): NewLine {
  const scale = length_m / lineLength(track) || 1;
  const out: LatLon[] = [];
  const kept: [from: number, to: number, shift: number][] = [];
  let [done, longer] = [0, 0];
  const keep = (to: number) => {
    if (to > done) out.push(...stretchOf(track, length_m, done, to));
    kept.push([done, to, longer]);
  };
  for (const d of [...chosen].sort((a, b) => a.from_m - b.from_m)) {
    const from = Math.max(done, d.from_m); // neighbours can overlap a little
    keep(from);
    // The copy joins the route at exactly these places.
    const [start] = stretchOf(track, length_m, from, from);
    const [end] = stretchOf(track, length_m, d.to_m, d.to_m);
    const line = [start, ...d.ride_line.slice(1, -1), end];
    out.push(...line);
    longer += lineLength(line) * scale - (d.to_m - from);
    done = d.to_m;
  }
  keep(length_m);
  return {
    track: out,
    length_m: length_m + longer,
    place: (m) => {
      const piece = kept.find(([from, to]) => m >= from && m <= to);
      return piece ? m + piece[2] : null;
    },
  };
}

/** A crossing that misses a cue, an icon on the map of RideWithGPS, or both. */
export interface Suggestion {
  /** Its place, so it stays the same when the line changes somewhere else. */
  id: string;
  at_m: number;
  lat: number;
  lon: number;
  text: string;
  cue: boolean;
  icon: boolean;
}

/** RideWithGPS spaces the stops of the cue sheet this far apart, and an icon must not push a control off it. */
const ICON_ROOM_M = 160;

export function suggestions(crossings: Crossing[], line: NewLine, { cues, icons, route }: Pick<Comparison, "cues" | "icons" | "route">): Suggestion[] {
  const known = cues.flatMap((c) => {
    const at_m = line.place(c.at_m);
    return at_m === null ? [] : [{ ...c, at_m }];
  });
  const near = (at: LatLon, p: { lat: number; lon: number }) => metresBetween(at, [p.lat, p.lon]);
  const times = new Map<string, number>();
  const all = crossings.map((c) => c.at_m);
  return crossings.flatMap(({ at_m, at, diagonal }) => {
    const spot = at.map((x) => x.toFixed(5)).join();
    const time = (times.get(spot) ?? 0) + 1; // the route can come by more than once
    times.set(spot, time);
    const cue = known.find((c) => covers(c, at_m, all));
    const icon = icons.some((p) => near(at, p) <= (aboutRails(p.text) ? SAME_CROSSING_M : p.type === "caution" ? ANY_WARNING_M : -1));
    const crowded = [...route.controls, ...icons.filter((p) => p.type === "control")].some((c) => near(at, c) < ICON_ROOM_M);
    const wants = { cue: !cue, icon: !icon && !crowded };
    if (!wants.cue && !wants.icon) return [];
    const text = cue && aboutRails(cue.text) && cue.text.length <= 60 ? cue.text.replace(/\s+/g, " ") : diagonal ? TRACKS_DIAGONAL : TRACKS;
    return [{ id: `rail-${spot}-${time}`, at_m, lat: at[0], lon: at[1], text, ...wants }];
  });
}

/** A control that has a cue, but no icon on the map of RideWithGPS. */
export interface ControlIcon {
  name: string;
  /** Along the new line. */
  at_m: number;
  lat: number;
  lon: number;
  text: string;
}

const SAME_CONTROL_M = 500; // the same as on the server
const ON_LINE_M = 60;

/** The controls of the original that get an icon in the copy, because that is only possible while a route is created. */
export function controlIcons(line: NewLine, { icons, route }: Pick<Comparison, "icons" | "route">): ControlIcon[] {
  const out: ControlIcon[] = [];
  for (const { name, label, lat, lon, at_m: before } of route.controls) {
    const at: LatLon = [lat, lon];
    const at_m = line.place(before);
    if (at_m === null || metresBetween(at, placeAt(route.track, route.length_m, before)) > ON_LINE_M) continue;
    // One icon in a place: another kind of icon close by could cost the control its place on the cue sheet.
    const taken = icons.some((p) => metresBetween(at, [p.lat, p.lon]) < (p.type === "control" || NUMBERED.test(p.text) ? SAME_CONTROL_M : ICON_ROOM_M));
    if (taken || out.some((p) => metresBetween(at, [p.lat, p.lon]) < ICON_ROOM_M)) continue;
    out.push({ name, at_m, lat, lon, text: /[\p{L}\d]/u.test(label) ? label : CONTROL });
  }
  return out;
}
