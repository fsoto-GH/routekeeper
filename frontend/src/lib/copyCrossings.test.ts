import { describe, expect, it } from "vitest";
import type { Difference, LatLon } from "../api/types";
import { comparison } from "../test/fixture";
import { controlIcons, newLine, suggestions } from "./copyCrossings";
import { lineLength } from "./geo";

const at = (x: number, y = 0): LatLon => [42.5 + y / 111_195, -88.5 + x / (111_195 * Math.cos((42.5 * Math.PI) / 180))];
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
  expect(found.map(({ at_m, text, cue, icon }) => [at_m, text, cue, icon])).toEqual([
    [4000, "Diagonal railroad tracks!", true, true],
    [7000, "Diagonal tracks", false, true],
    [9950, "Railroad tracks", true, false],
  ]);
});

it("names a crossing by its place, and each time the route comes by apart", () => {
  const nothing = { route, cues: [], icons: [] };
  const ids = (found: ReturnType<typeof crossing>[]) => suggestions(found, line, nothing).map((s) => s.id);
  const [first, second] = ids([crossing(1000, at(1000)), crossing(8000, at(1000))]);
  expect(first).not.toBe(second);
  expect(ids([crossing(1200, at(1000)), crossing(8300, at(1000))])).toEqual([first, second]);
});

describe("icons for controls", () => {
  const control = (name: string, x: number, label = `${name}: Cafe`, y = 0) => ({ name, label, lat: at(x, y)[0], lon: at(x, y)[1], at_m: x });
  const icon = (type: string, x: number, text = "") => ({ type, text, lat: at(x)[0], lon: at(x)[1] });
  const names = (controls: ReturnType<typeof control>[], icons: ReturnType<typeof icon>[] = []) =>
    controlIcons(line, { route: { ...route, controls }, icons }).map((c) => [c.name, Math.round(c.at_m), c.text]);

  it("go to the ones without any, at their place on the new line", () => {
    expect(names([control("Control 1", 1000), control("Control 2", 6000)])).toEqual([["Control 1", 1000, "Control 1: Cafe"], ["Control 2", 7000, "Control 2: Cafe"]]);
  });

  it("are left out where the control or another icon has one, or the control is not on the new line", () => {
    const controls = [control("A", 1000), control("B", 2000), control("C", 3500), control("D", 6000), control("E", 8000), control("F", 9000, "F", 100)];
    expect(names(controls, [icon("control", 1400), icon("food", 2100), icon("generic", 6400, "Control 4"), icon("food", 8200)]).map(([n]) => n)).toEqual(["E"]);
  });

  it("are one for a start and finish in the same place, and never without a name", () => {
    expect(names([{ ...control("Control", 1000, " - "), at_m: 1000 }, control("Control 9", 1050)])).toEqual([["Control", 1000, "Control"]]);
  });
});
