import { describe, expect, it } from "vitest";
import type { LatLon } from "../api/types";
import { boundsOf, furthestPoint, metresBetween, middlePoint, sketchLine, withoutStretches } from "./geo";

const road: LatLon[] = [[42, -88], [42, -87.99]];

it("finds the bounds of several lines", () => {
  expect(boundsOf(road, [[42.5, -88.2]])).toEqual([-88.2, 42, -87.99, 42.5]);
  expect(boundsOf([], [])).toBeNull();
});

it("measures short distances", () => {
  expect(metresBetween([42, -88], [42.001, -88])).toBeCloseTo(111.3, 0);
  expect(metresBetween(road[0], road[1])).toBeCloseTo(826.3, 0);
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

describe("a line without some stretches", () => {
  const line: LatLon[] = [[42, -88], [42, -87.9], [42, -87.8]];

  it("keeps the pieces between them, at the server's distances", () => {
    // Said to be 200 m long, so the middle point is at 100 m.
    const pieces = withoutStretches(line, 200, [[150, 160], [50, 120]]);
    expect(pieces.map((p) => p.map(([, lon]) => Number(lon.toFixed(4))))).toEqual([[-88, -87.95], [-87.88, -87.85], [-87.84, -87.8]]);
  });

  it("can lose its start or its end", () => {
    expect(withoutStretches(line, 200, [[0, 100]])).toEqual([[line[1], line[2]]]);
    expect(withoutStretches(line, 200, [[100, 201]])).toEqual([[line[0], line[1]]]);
    expect(withoutStretches(line, 200, [])).toEqual([line]);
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
