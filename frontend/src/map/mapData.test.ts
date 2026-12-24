import { describe, expect, it } from "vitest";
import { boundsOf } from "../lib/geo";
import { comparison, difference } from "../test/fixture";
import { controlMarks, differenceFeatures, linesFeature, numberMarks, viewBounds } from "./mapData";
import { lineLayers } from "./mapStyles";
import { spreadOffsets, type Point } from "./spread";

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

  it("follow the ride for a detour, and the route for a gap or a skipped section", () => {
    const skip = difference(5, { kind: "skip" });
    const [detour, gap, skipped] = differenceFeatures([difference(5), difference(4), skip], {}).features;
    const start = (f: typeof detour) => (f.geometry as GeoJSON.LineString).coordinates[0];
    expect(start(detour)).toEqual([...difference(5).ride_line[0]].reverse());
    expect(start(gap)).toEqual([...difference(4).route_line[0]].reverse());
    expect(start(skipped)).toEqual([...skip.route_line[0]].reverse());
    expect(skipped.properties).toMatchObject({ tone: "review", pattern: "dotted", width: 6 });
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
  expect(layers.slice(0, 2).map((l) => l.id)).toEqual(["rk-route", "rk-ride"]);
  expect(layers[0].paint!["line-color"]).toBe("--rk-map-route");
  expect(layers.slice(2).every((l) => l.source === "rk-differences")).toBe(true);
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
