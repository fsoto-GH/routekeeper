import { describe, expect, it } from "vitest";
import type { Difference, LatLon } from "../api/types";
import { boundsOf } from "../lib/geo";
import { comparison, difference } from "../test/fixture";
import { changesDrawing, comparisonDrawing, controlMarks, differenceFeatures, distanceFeatures, drawnLines, linesFeature, numberMarks, routeFeature, viewBounds } from "./mapData";
import { lineLayers } from "./mapStyles";
import { arrowLayers } from "./arrows";
import { placeLabels, spreadOffsets, type Point } from "./spread";

const { differences, route } = comparison;
const props = (decisions: Parameters<typeof differenceFeatures>[1], items = differences) =>
  Object.fromEntries(differenceFeatures(items, decisions).features.map((f) => [f.properties!.n, f.properties]));

describe("difference lines", () => {
  it("differ by kind and decision", () => {
    expect(props({})[3]).toMatchObject({ tone: "review", pattern: "solid", width: 6 });
    expect(props({})[1]).toMatchObject({ tone: "quiet", pattern: "solid", width: 4 });
    expect(props({})[4]).toMatchObject({ tone: "quiet", pattern: "dotted" });
    expect(props({ 3: "use" })[3]).toMatchObject({ tone: "use", pattern: "solid" });
    expect(props({ 3: "keep" })[3]).toMatchObject({ tone: "quiet", pattern: "dashed" });
  });

  const drawn = (d: Difference, decisions: Parameters<typeof differenceFeatures>[1] = {}) =>
    differenceFeatures([d], decisions).features.map((f) => {
      const [lon, lat] = (f.geometry as GeoJSON.LineString).coordinates[1];
      const on = (line: LatLon[]) => line[1]?.[0] === lat && line[1][1] === lon;
      return `${on(d.ride_line) ? "ride" : on(d.route_line) ? "route" : "?"} ${f.properties!.tone} ${f.properties!.pattern}`;
    });

  it("follow the ride, or the route where there is no ride", () => {
    expect(drawn(difference(5))).toEqual(["ride review solid"]);
    expect(drawn(difference(4))).toEqual(["route quiet dotted"]);
  });

  it("show both lines of a skipped section until it is decided", () => {
    expect(drawn(difference(5, { kind: "skip" }))).toEqual(["route review dotted", "ride review solid"]);
  });

  it.each(["detour", "skip"] as const)("are green only for what goes in the copy (%s)", (kind) => {
    const d = difference(5, { kind });
    expect(drawn(d, { 5: "use" })).toEqual(["route quiet removed", "ride use solid"]);
    expect(drawn(d, { 5: "keep" })).toEqual(["ride quiet dashed"]);
  });

  it("take the place of the route they leave out", () => {
    const pieces = (decisions: Parameters<typeof differenceFeatures>[1]) => routeFeature(route, differences, decisions).geometry.coordinates;
    expect(pieces({ 5: "keep" })).toHaveLength(1);
    expect(pieces({ 5: "use" })).toHaveLength(2);
    expect(pieces({ 3: "use", 5: "use" })).toHaveLength(3);
    expect(arrowLayers().at(-1)!.filter).toEqual(["!=", ["get", "pattern"], "removed"]);
  });

  it("are left out when there is nothing to draw", () => {
    expect(differenceFeatures([difference(1, { ride_line: [[42, -88]] })], {}).features).toEqual([]);
    expect(linesFeature([[[42, -88]], [[42, -88], [42, -87]]]).geometry.coordinates).toHaveLength(1);
  });
});

describe("marks", () => {
  it("puts one number on every difference that has a place", () => {
    expect(numberMarks(differences, {}).map((m) => m.n)).toEqual([1, 2, 3, 4, 5]);
    expect(numberMarks([difference(1, { ride_line: [], route_line: [] })], {})).toEqual([]);
    expect(numberMarks([difference(1, { ride_line: [], route_line: [[42, -88]] })], {})[0].at).toEqual([42, -88]);
  });

  it("marks every whole kilometre or mile, at the server's distances", () => {
    // Two points only, and a length that is not the one worked out here.
    const road = { track: [[42, -88], [42, -87]] as [number, number][], length_m: 100_500 };
    const marks = distanceFeatures(road, "km").features;
    expect(marks).toHaveLength(100);
    expect(marks[49].properties).toEqual({ text: "50 km", step: 10 });
    expect([marks[0], marks[4], marks[39], marks[99]].map((m) => m.properties!.step)).toEqual([1, 5, 20, 100]);
    expect((marks[49].geometry as GeoJSON.Point).coordinates[0]).toBeCloseTo(-88 + 50 / 100.5, 6);
    expect(distanceFeatures(road, "mi").features.at(-1)!.properties!.text).toBe("62 mi");
    expect(distanceFeatures(route, "km").features).toHaveLength(166);
  });

  it("joins controls at the same spot", () => {
    const [first] = route.controls;
    const marks = controlMarks([...route.controls, { ...first, name: "Finish control", at_m: route.length_m }]);
    expect(marks.map((m) => m.name)).toEqual(["Lake Geneva, Finish control", "Harvard", "Woodstock"]);
  });
});

it("shows both lines of the selected difference, or the whole route", () => {
  const d = difference(5);
  expect(viewBounds(comparison, 5)).toEqual(boundsOf(d.route_line, d.ride_line));
  expect(viewBounds(comparison, null)).toEqual(boundsOf(route.track, ...comparison.ride.lines));
});

it("draws the ride over the route and differences on top", () => {
  const layers = lineLayers((name) => name);
  expect(layers.slice(0, 3).map((l) => l.id)).toEqual(["rk-difference-removed", "rk-route", "rk-ride"]);
  expect(layers[1].paint!["line-color"]).toBe("--rk-map-route");
  expect(layers.slice(3).every((l) => l.source === "rk-differences")).toBe(true);
});

describe("names of controls", () => {
  const place = (marks: Point[], circles: Point[] = []) => placeLabels(marks, marks.map(() => 80), circles, [400, 300]);

  it("go to a side with room", () => {
    expect(place([[100, 100]])).toEqual(["right"]);
    expect(place([[380, 100]])).toEqual(["left"]); // the edge of the map
    expect(place([[100, 100], [150, 100], [200, 100]])).toEqual(["left", "above", "right"]);
    expect(place([[100, 100]], [[140, 95]])).toEqual(["left"]);
  });

  it("are left out where there is none, but the two ends stay", () => {
    const crowd = Array.from({ length: 12 }, (_, i): Point => [100 + i * 10, 100]);
    const sides = place(crowd);
    expect([sides[0], sides[11]].includes(null)).toBe(false);
    expect(sides).toContain(null);
    expect(place([])).toEqual([]);
  });
});

describe("spreading marks", () => {
  const apart = (points: Point[], gap: number) => {
    const at = spreadOffsets(points, gap).map(([x, y], i) => [points[i][0] + x, points[i][1] + y]);
    return at.every((a, i) => at.every((b, j) => i === j || Math.hypot(a[0] - b[0], a[1] - b[1]) >= gap - 2));
  };

  it("leaves marks with room alone", () => {
    expect(spreadOffsets([[0, 0], [100, 0]], 36)).toEqual([[0, 0], [0, 0]]);
  });

  it("separates marks that overlap or coincide", () => {
    expect(apart([[0, 0], [10, 0]], 36)).toBe(true);
    expect(apart([[5, 5], [5, 5], [8, 5]], 36)).toBe(true);
  });
});

describe("the lines that can be clicked", () => {
  it("are the route, the ride and the differences", () => {
    const lines = drawnLines(comparisonDrawing(route, differences, { 3: "use" }), comparison.ride.lines);
    for (const line of [differences.find((d) => d.n === 3)!.route_line, ...comparison.ride.lines]) expect(lines).toContainEqual(line);
    expect(lines.flat()).toContainEqual(route.track[1]);
  });

  it("are the copy and what it left out", () => {
    const [line, original_line]: LatLon[][] = [[[42.5, -88.5], [42.6, -88.5]], [[42.5, -88.5], [42.5, -88.6]]];
    const section = { n: 1, from_m: 10, to_m: 20, original_from_m: 10, original_to_m: 20, line, original_line, near: { name: "Start", offset_m: 0 } };
    expect(drawnLines(changesDrawing(route, [section]), [])).toEqual(expect.arrayContaining([line, original_line]));
  });
});
