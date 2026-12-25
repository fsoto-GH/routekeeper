/**
 * Checks that an answer of the server has everything the page reads. Without it, an answer from another
 * version of the server breaks the page later, somewhere that has nothing to do with the request.
 */
import type { Changes, Comparison, Control, Copy, CueNote, Difference, Near, Ride, RidePage, RouteSummary, Section, Session, SideTrip } from "./types";

/** Where the first wrong part is, such as "cues" or "differences.0.near", or null when all is well. "" is the value itself. */
export type Shape = (value: unknown) => string | null;

const when = (ok: (value: unknown) => boolean): Shape => (value) => (ok(value) ? null : "");
const text = when((v) => typeof v === "string");
const number = when(Number.isFinite);
const flag = when((v) => typeof v === "boolean");
const pair = when((v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite));
const oneOf = (...names: string[]) => when((v) => names.includes(v as string));
const maybe = (shape: Shape): Shape => (v) => (v === null ? null : shape(v));

const inside = (key: string | number, wrong: string) => (wrong ? `${key}.${wrong}` : `${key}`);

const list = (item: Shape): Shape => (value) => {
  if (!Array.isArray(value)) return "";
  for (let i = 0; i < value.length; i++) {
    const wrong = item(value[i]);
    if (wrong !== null) return inside(i, wrong);
  }
  return null;
};

/** Every field of T needs a check, so a new field cannot be forgotten. */
function object<T>(fields: { [K in keyof Required<T>]: Shape }): Shape {
  const all = Object.entries<Shape>(fields);
  return (value) => {
    if (typeof value !== "object" || value === null) return "";
    for (const [key, shape] of all) {
      const wrong = shape((value as Record<string, unknown>)[key]);
      if (wrong !== null) return inside(key, wrong);
    }
    return null;
  };
}

const near = object<Near>({ name: text, offset_m: number });
const line = list(pair);

export const session = object<Session>({ can_connect: flag, connected: flag, name: maybe(text) });

export const ridePage = object<RidePage>({
  rides: list(object<Ride>({ id: text, name: text, date: maybe(text), length_m: number })),
  next_page: maybe(number),
});

export const route = object<RouteSummary>({
  id: maybe(text), name: text, url: maybe(text), length_m: number, loop: flag, track: line,
  controls: list(object<Control>({ name: text, label: text, lat: number, lon: number, at_m: number })),
});

export const comparison = object<Comparison>({
  route,
  cues: list(object<Comparison["cues"][number]>({ text, type: text, at_m: number })),
  icons: list(object<Comparison["icons"][number]>({ text, type: text, lat: number, lon: number })),
  ride: object<Comparison["ride"]>({ name: maybe(text), date: maybe(text), length_m: number, lines: list(line) }),
  direction: oneOf("forward", "reverse"),
  start_m: maybe(number),
  coverage_pct: number,
  differences: list(object<Omit<Difference, "on_roads" | "road_names">>({
    n: number, kind: oneOf("detour", "skip", "spur", "controle", "gap"), repeat: flag, from_m: number, to_m: number,
    route_m: number, ride_m: number, max_sep_m: number, crosses_start: flag, incomplete: flag, route_line: line, ride_line: line,
    side_trips: list(object<SideTrip>({ cuts: list(pair), at_m: number, length_m: number, turned_back: flag })),
    near,
  })),
});

const visibility = oneOf("public", "private");

export const copy = object<Copy>({
  id: text, url: text, name: text, length_m: number, visibility, visibility_ok: flag, cues_ok: flag,
});

const CUE = { id: text, text, type: text, at_m: number, lat: number, lon: number };
const cues = list(object<CueNote>(CUE));

export const changes = object<Changes>({
  copy: route, original: route, visibility: maybe(visibility), editable: flag, no_cues: flag,
  sections: list(object<Section>({
    n: number, from_m: number, to_m: number, original_from_m: number, original_to_m: number, line, original_line: line, near,
  })),
  cues, new_cues: cues, check_cues: cues, removed_cues: cues,
  edited_cues: list(object<Changes["edited_cues"][number]>({ ...CUE, was: text })),
  new_icons: list(object<Changes["new_icons"][number]>({ text, type: text, lat: number, lon: number, at_m: number })),
  lost_controls: list(object<Changes["lost_controls"][number]>({ text, lat: number, lon: number })),
});

/** What comes back after saving cues. Whether `changes` can be used is looked at apart, because it was saved either way. */
export const saved = object<{ changes: unknown }>({ changes: when((v) => v !== undefined) });
