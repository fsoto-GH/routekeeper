import { expect, it } from "vitest";
import type { LatLon } from "../api/types";
import { findCrossings, type MappedRoad, type Rail } from "./crossings";
import { planeAround, type XY } from "./flat";

const { toLatLon } = planeAround([42.5, -88.5]);
const line = (...points: XY[]): LatLon[] => points.map(toLatLon);
const route = line([0, 0], [400, 0], [2000, 0]);
/** Tracks through a place on the route, at an angle to it. */
const rail = (x: number, degrees = 90, apart = false): Rail => {
  const [dx, dy] = [Math.cos((degrees * Math.PI) / 180) * 300, Math.sin((degrees * Math.PI) / 180) * 300];
  return { points: line([x - dx, -dy], [x + dx, dy]), apart };
};
const road = (apart: boolean, from = 0, to = 2000): MappedRoad => ({ points: line([from, 2], [to, 2]), oneway: 0, foot: false, apart });
const find = (rails: Rail[], roads = [road(false)], length = 2000) =>
  findCrossings(route, length, rails, roads).map((c) => [Math.round(c.at_m), c.diagonal]);

it("finds tracks across the route, by the distances of the server", () => {
  expect(find([rail(500), rail(1500, 60)])).toEqual([[500, false], [1500, false]]);
  expect(find([rail(500)], undefined, 4000)).toEqual([[1000, false]]);
  const [{ at }] = findCrossings(route, 2000, [rail(500)], []);
  expect(at[0]).toBeCloseTo(toLatLon([500, 0])[0], 6);
  expect(at[1]).toBeCloseTo(toLatLon([500, 0])[1], 6);
});

it("tells a slanted crossing, from either side", () => {
  expect(find([rail(500, 30), rail(1500, 150)])).toEqual([[500, true], [1500, true]]);
});

it("counts tracks side by side once", () => {
  expect(find([rail(500), rail(505), rail(540), rail(700)])).toEqual([[500, false], [700, false]]);
});

it("leaves out what a rider does not ride over", () => {
  expect(find([rail(500, 90, true)])).toEqual([]); // the tracks are on a bridge
  expect(find([rail(500), rail(1500)], [road(true, 300, 700), road(false, 700, 2000)])).toEqual([[1500, false]]); // the road is
  expect(find([rail(500, 4)])).toEqual([]); // beside the road
  expect(find([{ points: line([500, 20], [500, 300]), apart: false }])).toEqual([]);
});

it("is not misled by a bridge across the route", () => {
  const over: MappedRoad = { points: line([500, -50], [500, 50]), oneway: 0, foot: false, apart: true };
  expect(find([rail(500)], [road(false), over])).toEqual([[500, false]]);
});
