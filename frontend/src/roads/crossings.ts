/** Finds where a route crosses railroad tracks at the same level. */
import type { LatLon } from "../api/types";
import { distancesOn } from "../lib/geo";
import { apart, between, Finder, Line, planeAround, turnBetween, type XY } from "./flat";
import type { Road } from "./follow";

export interface Rail {
  points: LatLon[];
  /** On a bridge or in a tunnel, so nobody rides over it. */
  apart: boolean;
}

/** A road that knows whether it is on a bridge or in a tunnel. */
export type MappedRoad = Road & { apart: boolean };

export interface Crossing {
  at_m: number;
  at: LatLon;
  /** The tracks run at a slant to the road, which can catch a wheel. */
  diagonal: boolean;
}

const CELL_M = 100;
const ONE_CROSSING_M = 60; // several tracks side by side are one place for a rider
const ALONG = (10 * Math.PI) / 180; // closer to parallel than this is riding beside the tracks
const DIAGONAL = Math.PI / 4;
const ROAD_REACH_M = 15;
const ROAD_ANGLE = (35 * Math.PI) / 180;

const cellOf = ([x, y]: XY): [number, number] => [Math.floor(x / CELL_M), Math.floor(y / CELL_M)];

/** Places along a segment, close enough together to not skip a cell and its neighbours. */
function stepsOn(a: XY, b: XY): XY[] {
  const n = Math.ceil(apart(a, b) / CELL_M) || 1;
  return Array.from({ length: n + 1 }, (_, k) => between(a, b, k / n));
}

/** Where a-b meets c-d, as a part of a-b. */
function meets(a: XY, b: XY, c: XY, d: XY): number | null {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const cross = ux * vy - uy * vx;
  if (!cross) return null;
  const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / cross;
  const u = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

const headingOf = (a: XY, b: XY) => Math.atan2(b[1] - a[1], b[0] - a[0]);

interface FlatRoad {
  points: XY[];
  apart: boolean;
}

const passes = ({ points }: FlatRoad, [x, y]: XY, reach: number) =>
  points.some((p) => p[0] > x - reach) && points.some((p) => p[0] < x + reach) && points.some((p) => p[1] > y - reach) && points.some((p) => p[1] < y + reach);

/** Whether the road that is ridden here goes over or under everything else. */
function roadIsApart(at: XY, heading: number, roads: FlatRoad[]): boolean {
  const near = roads.filter((r) => passes(r, at, ROAD_REACH_M));
  const hits = new Finder(near.map((r) => new Line(r.points))).near(at, heading, ROAD_REACH_M, ROAD_ANGLE);
  return hits.length > 0 && near[hits.reduce((a, b) => (b.away < a.away ? b : a)).line].apart;
}

export function findCrossings(track: LatLon[], length_m: number, rails: Rail[], roads: MappedRoad[]): Crossing[] {
  if (track.length < 2) return [];
  const plane = planeAround(track[Math.floor(track.length / 2)]);
  const route = track.map(plane.toXY);
  const along = distancesOn(track, length_m);
  const cells = new Map<string, [a: XY, b: XY][]>();
  for (const rail of rails) {
    if (rail.apart) continue;
    const points = rail.points.map(plane.toXY);
    for (let i = 1; i < points.length; i++) {
      const piece: [XY, XY] = [points[i - 1], points[i]];
      for (const key of new Set(stepsOn(...piece).map((p) => cellOf(p).join()))) {
        const cell = cells.get(key);
        if (cell) cell.push(piece);
        else cells.set(key, [piece]);
      }
    }
  }
  if (!cells.size) return [];

  const found: { m: number; at: XY; angle: number; heading: number }[] = [];
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1], route[i]];
    const near = new Set<[XY, XY]>();
    for (const p of stepsOn(a, b)) {
      const [cx, cy] = cellOf(p);
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) cells.get(`${x},${y}`)?.forEach((r) => near.add(r));
    }
    for (const [c, d] of near) {
      const t = meets(a, b, c, d);
      if (t === null) continue;
      const off = turnBetween(headingOf(a, b), headingOf(c, d));
      const angle = Math.min(off, Math.PI - off);
      if (angle < ALONG) continue;
      found.push({ m: along[i - 1] + t * (along[i] - along[i - 1]), at: between(a, b, t), angle, heading: headingOf(a, b) });
    }
  }
  found.sort((p, q) => p.m - q.m);

  const flatRoads = roads.map((r) => ({ points: r.points.map(plane.toXY), apart: r.apart }));
  const out: Crossing[] = [];
  let last = -Infinity;
  for (const { m, at, angle, heading } of found) {
    if (roadIsApart(at, heading, flatRoads)) continue;
    if (m - last < ONE_CROSSING_M) out[out.length - 1].diagonal ||= angle < DIAGONAL;
    else out.push({ at_m: m, at: plane.toLatLon(at), diagonal: angle < DIAGONAL });
    last = m;
  }
  return out;
}
