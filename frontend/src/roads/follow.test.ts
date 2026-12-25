import { describe, expect, it } from "vitest";
import type { LatLon } from "../api/types";
import { lineLength } from "../lib/geo";
import { followRoads, nameAfter, type Road, type RoadMap } from "./follow";
import { tilesAlong } from "./tiles";

const M = 1 / 111_195;
const COS = Math.cos((42 * Math.PI) / 180);
/** Metres east and north of a corner. */
const at = (x: number, y: number): LatLon => [42 + y * M, -88 + (x * M) / COS];
const xy = ([lat, lon]: LatLon) => [((lon + 88) * COS) / M, (lat - 42) / M];
const road = (points: [number, number][], more: Partial<Road> = {}): Road => ({ points: points.map(([x, y]) => at(x, y)), oneway: 0, foot: false, ...more });
/** A GPS line through some places: a point each 7 m, up to `off` metres to the side. */
function ride(places: [number, number][], off = 5): LatLon[] {
  const out: LatLon[] = [];
  let k = 0;
  places.slice(1).forEach(([x1, y1], i) => {
    const [x0, y0] = places[i];
    const length = Math.hypot(x1 - x0, y1 - y0);
    for (let m = 0; m < length; m += 7) {
      const side = off * Math.sin(k++ / 6);
      out.push(at(x0 + ((x1 - x0) * m - (y1 - y0) * side) / length, y0 + ((y1 - y0) * m + (x1 - x0) * side) / length));
    }
  });
  return [...out, at(...places[places.length - 1])];
}
const roads = (...r: Road[]): RoadMap => ({ roads: r, names: [] });
const furthest = (line: LatLon[], away: (x: number, y: number) => number) => Math.max(...line.map((p) => away(...(xy(p) as [number, number]))));

const east = road([[-300, 0], [900, 0]]);
const north = road([[400, -300], [400, 900]]);
const corner: [number, number][] = [[0, 0], [400, 0], [400, 400]];
const offCorner = (x: number, y: number) => Math.min(Math.abs(y) + Math.max(0, x - 400), Math.abs(x - 400) + Math.max(0, -y));

describe("followRoads", () => {
  it("puts a wobbly line on the roads, with a clean corner", () => {
    const found = followRoads(ride(corner), [], [], roads(east, north))!;
    expect(furthest(found.line, offCorner)).toBeLessThan(0.5);
    expect(found.line.some((p) => Math.hypot(xy(p)[0] - 400, xy(p)[1]) < 1)).toBe(true);
    expect(Math.abs(lineLength(found.line) - 800)).toBeLessThan(15);
    expect(found.road_m).toBeGreaterThan(780);
    expect(found.two_m).toBe(0);
  });

  it("keeps the GPS line where the map has no road", () => {
    const found = followRoads(ride([[0, 0], [400, 0], [400, 300], [800, 300]]), [], [], roads(east))!;
    const path = found.line.filter((p) => xy(p)[1] > 60);
    expect(path.length).toBeGreaterThan(20);
    expect(found.road_m).toBeGreaterThan(330);
    expect(found.road_m).toBeLessThan(480);
  });

  it("leaves the line alone, and says so, where a path beside the road fits as well", () => {
    const found = followRoads(ride([[0, 5], [600, 5]], 1), [], [], roads(east, road([[-300, 10], [900, 10]])))!;
    expect(found.two_m).toBeGreaterThan(550);
    expect(found.road_m).toBe(0);
    expect(furthest(found.line, (_, y) => Math.abs(y - 5))).toBeLessThan(1.5);
  });

  it("does not mind a sidewalk", () => {
    const found = followRoads(ride([[0, 4], [600, 4]], 1), [], [], roads(east, road([[-300, 7], [900, 7]], { foot: true })))!;
    expect(found.two_m).toBe(0);
    expect(furthest(found.line, (_, y) => Math.abs(y))).toBeLessThan(0.5);
  });

  it("does not step onto a crossing where the GPS cuts a corner", () => {
    const cut = ride([[0, 0], [385, 0], [400, 15], [400, 400]], 0);
    const found = followRoads(cut, [], [], roads(east, north, road([[380, -5], [405, 20]], { foot: true })))!;
    expect(furthest(found.line, offCorner)).toBeLessThan(0.5);
  });

  it("takes the side of a divided road that goes the right way", () => {
    const wrong = road([[-300, 0], [900, 0]], { oneway: -1 });
    const right = road([[-300, -14], [900, -14]], { oneway: 1 });
    const found = followRoads(ride([[0, -5], [600, -5]], 1), [], [], roads(wrong, right))!;
    expect(furthest(found.line, (_, y) => Math.abs(y + 14))).toBeLessThan(0.5);
  });

  it("goes out and back on the same road", () => {
    const found = followRoads(ride([[0, 0], [500, 0], [0, 0]], 3), [], [], roads(east))!;
    expect(Math.abs(lineLength(found.line) - 1000)).toBeLessThan(30);
    expect(furthest(found.line, (_, y) => Math.abs(y))).toBeLessThan(0.5);
  });

  it("begins and ends where it leaves and joins the route", () => {
    const found = followRoads(ride(corner), [at(-150, 0), at(0, 0)], [at(400, 400), at(400, 550)], roads(east, north))!;
    const [first, last] = [xy(found.line[0]), xy(found.line[found.line.length - 1])];
    expect(Math.hypot(first[0], first[1])).toBeLessThan(5);
    expect(Math.hypot(last[0] - 400, last[1] - 400)).toBeLessThan(5);
  });

  it("joins at the corner, when the ends lie past it", () => {
    // The route goes on north from a corner, and the ride came back onto it from the west.
    const found = followRoads(ride([[0, 0], [400, 0]], 2).concat([at(400, -9)]), [at(-150, 0), at(0, 0)],
      [at(400, -9), at(400, 150)], roads(east, north), [20, 20])!;
    const end = xy(found.line[found.line.length - 1]);
    expect(found.early_m).toBe(0);
    expect(Math.abs(found.late_m - 9)).toBeLessThan(2);
    expect(Math.hypot(end[0] - 400, end[1])).toBeLessThan(2);
    expect(furthest(found.line, (_, y) => Math.abs(y))).toBeLessThan(2);
  });

  it("measures the names along the line, also when that goes far north", () => {
    // 40 km north, then 40 km east: on a plane around its start, the part east is much too long.
    const turn: LatLon = [42 + 40_000 * M, -88];
    const end: LatLon = [turn[0], -88 + (40_000 * M) / Math.cos((turn[0] * Math.PI) / 180)];
    const far = (a: LatLon, b: LatLon) => Array.from({ length: 801 }, (_, i): LatLon => [a[0] + ((b[0] - a[0]) * i) / 800, a[1] + ((b[1] - a[1]) * i) / 800]);
    const [up, over] = [far([42, -88], turn), far(turn, end)];
    const two = [{ points: up, name: "Up" }, { points: over.slice(0, 601), name: "Over" }, { points: over.slice(600), name: "Last" }];
    const found = followRoads([...up, ...over.slice(1)], [], [], { roads: [up, over].map((points) => ({ points, oneway: 0, foot: false })), names: two })!;
    expect(found.names.map((n) => n.name)).toEqual(["Up", "Over", "Last"]);
    expect(Math.abs(found.names[2].from_m - 70_000)).toBeLessThan(12);
    expect(Math.abs(found.names[2].to_m - 80_000)).toBeLessThan(12);
  });

  it("does nothing useful with a line of no length", () => {
    expect(followRoads([at(0, 0), at(1, 0)], [], [], roads(east))).toBeNull();
  });

  it("knows the name of the road after a turn", () => {
    const names = [{ points: east.points, name: "Orth Road" }, { points: north.points, name: "Oak St" }];
    const found = followRoads(ride(corner), [], [at(400, 400), at(400, 550)], { roads: [east, north], names })!;
    expect(found.names.map((n) => n.name)).toEqual(["Orth Road", "Oak St"]);
    expect(nameAfter(found.names, 400)).toBe("Oak St");
    expect(nameAfter(found.names, 100)).toBe("Orth Road");
    expect(nameAfter(found.names, 2000)).toBeNull();
  });
});

it("asks for the tiles along a line, without gaps", () => {
  const found = tilesAlong([[42, -88], [42, -87.9]]).map((t) => t.split("/").map(Number));
  const columns = [...new Set(found.map(([x]) => x))].sort((a, b) => a - b);
  expect(columns.length).toBe(columns[columns.length - 1] - columns[0] + 1);
  expect(columns.length).toBeGreaterThanOrEqual(5);
});
