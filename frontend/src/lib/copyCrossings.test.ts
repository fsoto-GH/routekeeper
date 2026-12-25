import { expect, it } from "vitest";
import type { Difference, LatLon } from "../api/types";
import { comparison } from "../test/fixture";
import { newLine, suggestions } from "./copyCrossings";
import { lineLength } from "./geo";

const at = (x: number, y = 0): LatLon => [42.5 + y / 111_320, -88.5 + x / (111_320 * Math.cos((42.5 * Math.PI) / 180))];
const track = [at(0), at(5000), at(10_000)];
const route = { ...comparison.route, track, length_m: 10_000, controls: [] };
/** 500 m to the side and back, so 1000 m longer. */
const detour = { from_m: 3000, to_m: 4000, ride_line: [at(3000), at(3000, 500), at(4000, 500), at(4000)] } as Difference;
const line = newLine(route, [detour]);
const crossing = (at_m: number, where: LatLon, diagonal = false) => ({ at_m, at: where, diagonal });

it("builds the line of the copy", () => {
  expect(line.length_m).toBeCloseTo(11_000, 0);
  expect(lineLength(line.track)).toBeCloseTo(11_000, -1);
  expect([2000, 3500, 6000].map((m) => line.place(m) && Math.round(line.place(m)!))).toEqual([2000, null, 7000]);
  expect(newLine(route, []).track).toEqual(track);
});

it("only offers what is missing", () => {
  const known = {
    route: { ...route, controls: [{ name: "Control 1", label: "", lat: at(9000)[0], lon: at(9000)[1], at_m: 9000 }] },
    cues: [{ text: "RR", type: "Danger", at_m: 1000 }, { text: "Diagonal tracks", type: "Danger", at_m: 6000 }, { text: "Tracks", type: "Danger", at_m: 3500 }],
    icons: [{ text: "Rail Crossing", type: "caution", lat: at(1000)[0], lon: at(1000)[1] }, { text: "Cafe", type: "food", lat: at(3500, 500)[0], lon: at(3500, 500)[1] }],
  };
  const found = suggestions([
    crossing(1000, at(1000)), // has both
    crossing(4000, at(3500, 500), true), // on the detour, where the old cue is gone
    crossing(7000, at(6000)), // has a cue
    crossing(9950, at(8950)), // an icon could push the control off the cue sheet
  ], line, known);
  expect(found.map(({ id, text, cue, icon }) => [id, text, cue, icon])).toEqual([
    ["rail-4000", "Diagonal railroad tracks!", true, true],
    ["rail-7000", "Diagonal tracks", false, true],
    ["rail-9950", "Railroad tracks", true, false],
  ]);
});
