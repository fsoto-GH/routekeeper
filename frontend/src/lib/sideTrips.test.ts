import { expect, it } from "vitest";
import type { LatLon, SideTrip } from "../api/types";
import { difference } from "../test/fixture";
import { sideTripText, toggleSideTrip, withoutSideTrips, wrongTurns } from "./sideTrips";

const line = Array.from({ length: 12 }, (_, i): LatLon => [42 + i / 1000, -88]);
const start: SideTrip = { cuts: [[0, 3]], at_m: 0, length_m: 92, turned_back: false };
const middle: SideTrip = { cuts: [[5, 7], [7, 9]], at_m: 609, length_m: 252, turned_back: true };
const d = difference(5, { ride_line: line, ride_m: 1000, side_trips: [start, middle] });

it("leaves out only the chosen side trips", () => {
  expect(withoutSideTrips(d)).toBe(d);
  expect(withoutSideTrips(d, [])).toBe(d);
  const one = withoutSideTrips(d, [0]);
  expect(one.ride_m).toBe(908);
  expect(one.ride_line).toEqual([line[0], ...line.slice(3)]);
  const both = withoutSideTrips(d, [1, 0]);
  expect(both.ride_m).toBe(656);
  expect(both.ride_line).toEqual([0, 3, 4, 5, 7, 9, 10, 11].map((i) => line[i]));
  expect(d.ride_line).toHaveLength(12);
});

it("says how far the rest of the line gets from the route", () => {
  const route: LatLon[] = [[42, -88], [42.01, -88]];
  const away = (lon: number, at: number): LatLon => [42 + at / 1000, -88 + lon];
  // A wrong turn of about 1600 m, and then a line that stays about 160 m away.
  const ride = [away(0, 0), away(0.02, 0), away(0, 0), away(0.002, 1), away(0.002, 9), away(0, 10)];
  const wrong = difference(5, { route_line: route, ride_line: ride, max_sep_m: 1652, side_trips: [{ cuts: [[0, 2]], at_m: 0, length_m: 3300, turned_back: true }] });
  expect(withoutSideTrips(wrong).max_sep_m).toBe(1652);
  expect(withoutSideTrips(wrong, [0]).max_sep_m).toBeCloseTo(165, -1);
});

it("starts without the wrong turns, but with the other side trips", () => {
  expect(wrongTurns([d, { ...d, n: 6, side_trips: [] }])).toEqual({ 5: [1], 6: [] });
});

it("switches a side trip on and off", () => {
  const once = toggleSideTrip({}, 5, 1);
  expect(toggleSideTrip(once, 5, 0)).toEqual({ 5: [1, 0] });
  expect(toggleSideTrip(once, 5, 1)).toEqual({ 5: [] });
});

it("says where the side trip is", () => {
  expect(sideTripText(d, start, "mi")).toBe("Leave out the side trip at the start (300 ft)");
  expect(sideTripText(d, middle, "km")).toBe("Leave out the side trip 0.6 km in (0.3 km)");
  expect(sideTripText(d, { ...start, cuts: [[8, 11]] }, "km")).toBe("Leave out the side trip at the end (90 m)");
});
