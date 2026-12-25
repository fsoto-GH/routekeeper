import { expect, it } from "vitest";
import type { CueNote, LatLon } from "../api/types";
import { placeAt, passesOf } from "./onRoute";
import { missingCrossings } from "./railCues";

const cue = (text: string, type: string, at_m: number): CueNote => ({ id: `${at_m}`, text, type, at_m, lat: 0, lon: 0 });
const crossings = [{ at_m: 1000.4, at: [42, -88] as LatLon, diagonal: false }, { at_m: 5000, at: [42, -88] as LatLon, diagonal: true }];
const missing = (...cues: CueNote[]) => missingCrossings(crossings, cues, {}).map((c) => c.at_m);

it("offers a cue for each crossing without one", () => {
  expect(missingCrossings(crossings, [], {})).toEqual([
    { id: "rail-1000", at_m: 1000.4, lat: 42, lon: -88, text: "Railroad tracks", type: "Danger" },
    { id: "rail-5000", at_m: 5000, lat: 42, lon: -88, text: "Diagonal railroad tracks!", type: "Danger" },
  ]);
});

it.each(["CAUTION: RR tracks", "Railroad", "Turn right after the train tracks", "RXR"])("sees that %s is about the crossing", (text) => {
  expect(missing(cue(text, "Generic", 800))).toEqual([5000]);
  expect(missing(cue(text, "Generic", 700))).toEqual([1000.4, 5000]);
});

it("needs a cue before the crossing, not after it", () => {
  expect(missing(cue("RR tracks", "Generic", 1200))).toEqual([1000.4, 5000]);
  expect(missing(cue("RR tracks", "Generic", 1050))).toEqual([5000]);
});

it("lets our own cue count for one crossing only", () => {
  const near = [1000, 1150].map((at_m) => ({ at_m, at: [42, -88] as LatLon, diagonal: false }));
  const left = (text: string, at_m: number) => missingCrossings(near, [cue(text, "Danger", at_m)], {}).map((c) => c.at_m);
  expect(left("Railroad tracks", 1000)).toEqual([1150]);
  expect(left("Railroad tracks", 910)).toEqual([1150]); // the points of a route can be far apart
  expect(left("2 railroad crossings", 940)).toEqual([]);
});

it("is not misled by names", () => {
  expect(missing(cue("Turn right onto Railroad Ave", "Right", 1000), cue("Prairie Trail", "Generic", 5000))).toEqual([1000.4, 5000]);
  expect(missing(cue("Rough road!", "Danger", 1040))).toEqual([5000]);
});

it("goes by what the copy will have", () => {
  const known = [cue("Tracks", "Danger", 1000)];
  expect(missingCrossings(crossings, known, { 1000: { do: "remove" }, "rail-5000": { do: "add", at_m: 5000, lat: 0, lon: 0, text: "Bump", type: "Generic" } }).map((c) => c.at_m)).toEqual([1000.4]);
});

it("finds each time the route comes by", () => {
  // Out and back along the same road, 1 km each way.
  const [a, b]: LatLon[] = [[42, -88], [42 + 1000 / 111_195, -88]];
  const track = [a, b, a];
  const near: LatLon = [42 + 300 / 111_195, -88 + 10 / 82_700];
  expect(passesOf(track, 2000, near, 25).map(Math.round)).toEqual([300, 1700]);
  expect(passesOf(track, 2000, near, 5)).toEqual([]);
  expect(passesOf(track, 2000, b, 25).map(Math.round)).toEqual([1000]);
  expect(placeAt(track, 2000, 1700)[0]).toBeCloseTo(near[0], 6);
});
