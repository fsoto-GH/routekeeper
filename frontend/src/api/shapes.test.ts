import { describe, expect, it } from "vitest";
import { comparison as fixture, difference } from "../test/fixture";
import type { Changes, Comparison, Copy, RidePage, Session } from "./types";
import * as shapes from "./shapes";

const cue = { id: "a-1", text: "Left", type: "Left", at_m: 10, lat: 42, lon: -88 };
const comparison: Comparison = {
  ...fixture,
  cues: [{ text: "Left", type: "Left", at_m: 10 }],
  icons: [{ text: "Rails", type: "caution", lat: 42, lon: -88 }],
  differences: [difference(5, { side_trips: [{ cuts: [[2, 5]], at_m: 100, length_m: 300, turned_back: false }] })],
};
const changes: Changes = {
  copy: fixture.route, original: fixture.route, visibility: "public", editable: true, no_cues: false,
  sections: [{ n: 1, from_m: 1, to_m: 2, original_from_m: 1, original_to_m: 2, line: [[42, -88]], original_line: [[42, -88]], near: { name: "Start", offset_m: 1 } }],
  cues: [cue], new_cues: [cue], edited_cues: [{ ...cue, was: "Right" }], check_cues: [cue], removed_cues: [cue],
  new_icons: [{ text: "Rails", type: "caution", lat: 42, lon: -88, at_m: 5 }],
  lost_controls: [{ text: "Control 2", lat: 42, lon: -88 }],
};
const session: Session = { can_connect: true, connected: true, name: "Ana" };
const rides: RidePage = { rides: [{ id: "1", name: "Ride", date: null, length_m: 5 }], next_page: 2 };
const copy: Copy = { id: "9", url: "https://ridewithgps.com/routes/9", name: "Copy", length_m: 5, visibility: "public", visibility_ok: true, cues_ok: true };

const ANSWERS: [string, shapes.Shape, object][] = [
  ["a comparison", shapes.comparison, comparison],
  ["the changes in a copy", shapes.changes, changes],
  ["the session", shapes.session, session],
  ["the rides", shapes.ridePage, rides],
  ["a copy", shapes.copy, copy],
];

/** The path of every value in it. Of a list, only the first item. A pair of numbers counts as one value. */
function paths(value: unknown, at: string[] = []): string[][] {
  if (typeof value !== "object" || value === null || (Array.isArray(value) && typeof value[0] === "number")) return [];
  const keys = Array.isArray(value) ? Object.keys(value).slice(0, 1) : Object.keys(value);
  return keys.flatMap((k) => [[...at, k], ...paths((value as Record<string, unknown>)[k], [...at, k])]);
}
function put(value: object, path: string[], to: unknown): object {
  const out = JSON.parse(JSON.stringify(value)) as object; // parts used twice become separate
  const last = path.slice(0, -1).reduce((v, k) => v[k] as Record<string, unknown>, out as Record<string, unknown>);
  last[path[path.length - 1]] = to;
  return out;
}

describe.each(ANSWERS)("%s", (_, shape, answer) => {
  it("fits when it is complete", () => expect(shape(answer)).toBeNull());
  it("does not fit without any one of its parts, and says which", () => {
    const all = paths(answer);
    expect(all.length).toBeGreaterThan(2);
    for (const path of all) {
      for (const wrong of [undefined, {}]) {
        // A part of it may be named instead.
        expect([path.join("."), shape(put(answer, path, wrong))?.startsWith(path.join("."))]).toEqual([path.join("."), true]);
      }
    }
  });
  it("does not fit when it is something else", () => {
    for (const other of [null, undefined, "text", [], 3]) expect(shape(other)).not.toBeNull();
  });
});

it("a comparison of the real code fits", () => expect(shapes.comparison(fixture)).toBeNull());
