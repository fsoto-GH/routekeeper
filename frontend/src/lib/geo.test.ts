import { describe, expect, it } from "vitest";
import type { LatLon } from "../api/types";
import { boundsOf, furthestPoint, metresBetween, middlePoint, sketchLine } from "./geo";

const road: LatLon[] = [[42, -88], [42, -87.99]];

it("finds the bounds of several lines", () => {
  expect(boundsOf(road, [[42.5, -88.2]])).toEqual([-88.2, 42, -87.99, 42.5]);
  expect(boundsOf([], [])).toBeNull();
});

it("measures short distances", () => {
  expect(metresBetween([42, -88], [42.001, -88])).toBeCloseTo(111.3, 0);
  expect(metresBetween(road[0], road[1])).toBeCloseTo(827, 0);
});

describe("where a number goes", () => {
  it("is the point furthest from the route", () => {
    const ride: LatLon[] = [[42, -88], [42.001, -87.998], [42.004, -87.995], [42.001, -87.992], [42, -87.99]];
    expect(furthestPoint(ride, road)).toEqual([42.004, -87.995]);
  });

  it("is halfway along a line by distance, not by points", () => {
    const [lat, lon] = middlePoint([[42, -88], [42, -87.999], [42, -87.998], [42, -87.99]]);
    expect(lat).toBe(42);
    expect(lon).toBeCloseTo(-87.995, 6);
    expect(middlePoint([[42, -88]])).toEqual([42, -88]);
  });
});

it("fits a sketch in its box, with north up", () => {
  const s = sketchLine([[42, -88], [42.1, -87.9]], 400, 200, 20)!;
  const [x0, y0] = s.place([42, -88]);
  const [x1, y1] = s.place([42.1, -87.9]);
  expect([y0, y1]).toEqual([180, 20]);
  expect(x1).toBeGreaterThan(x0);
  expect(x0).toBeGreaterThanOrEqual(20);
  expect(s.path).toBe(`M${x0} ${y0}L${x1} ${y1}`);
  expect(sketchLine([[42, -88]], 400, 200, 20)).toBeNull();
});
