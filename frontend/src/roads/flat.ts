/** Lines on a flat plane in metres, good enough within one change of a route. */
import type { LatLon } from "../api/types";

export type XY = [number, number];

const M_PER_DEG = 111_195; // the same as the server

export interface Plane {
  toXY: (p: LatLon) => XY;
  toLatLon: (p: XY) => LatLon;
}

export function planeAround([lat0, lon0]: LatLon): Plane {
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return {
    toXY: ([lat, lon]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG],
    toLatLon: ([x, y]) => [lat0 + y / M_PER_DEG, lon0 + x / kx],
  };
}

export const apart = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const between = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A line that knows its distances. */
export class Line {
  readonly along: number[] = [0];

  constructor(readonly points: XY[]) {
    for (let i = 1; i < points.length; i++) this.along.push(this.along[i - 1] + apart(points[i - 1], points[i]));
  }

  get length(): number {
    return this.along[this.along.length - 1];
  }

  /** The last point at or before a distance. */
  before(m: number): number {
    let [lo, hi] = [0, this.along.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.along[mid] <= m) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  at(m: number): XY {
    const i = Math.min(this.before(m), this.points.length - 2);
    const step = this.along[i + 1] - this.along[i];
    return between(this.points[i], this.points[i + 1], step ? Math.max(0, Math.min(1, (m - this.along[i]) / step)) : 0);
  }

  /** Which way it goes around a distance, in radians. */
  heading(m: number, reach = 12): number {
    const [a, b] = [this.at(Math.max(0, m - reach)), this.at(Math.min(this.length, m + reach))];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }

  /** The piece between two distances, backwards when `to` comes first. */
  piece(from: number, to: number): XY[] {
    const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
    const inside = this.points.filter((_, i) => this.along[i] > lo && this.along[i] < hi);
    const out = [this.at(lo), ...inside, this.at(hi)];
    return from <= to ? out : out.reverse();
  }

  /** The nearest place on the line between two distances. */
  nearest(p: XY, from = 0, to = this.length): { m: number; away: number } {
    let best = { m: from, away: apart(p, this.at(from)) };
    for (let i = this.before(from); i < this.points.length - 1 && this.along[i] <= to; i++) {
      const { t, away } = ontoSegment(p, this.points[i], this.points[i + 1]);
      const m = this.along[i] + t * (this.along[i + 1] - this.along[i]);
      if (away < best.away && m >= from && m <= to) best = { m, away };
    }
    const end = apart(p, this.at(to));
    return end < best.away ? { m: to, away: end } : best;
  }
}

export function ontoSegment(p: XY, a: XY, b: XY): { t: number; away: number } {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return { t, away: Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) };
}

/** The angle between two headings, 0 to pi. */
export function turnBetween(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return Math.min(d, 2 * Math.PI - d);
}

export interface Hit {
  /** Which line, by its place in the list. */
  line: number;
  /** Where on it. */
  m: number;
  away: number;
  at: XY;
  /** 1 when it is followed the way it was drawn, -1 the other way. */
  way: 1 | -1;
}

const CELL_M = 50;

/** Finds the lines that pass near a place and go the same way. */
export class Finder {
  private readonly cells = new Map<string, [line: number, segment: number][]>();

  constructor(readonly lines: Line[]) {
    lines.forEach(({ points }, line) => {
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const steps = Math.ceil(apart(a, b) / (CELL_M / 2)) + 1;
        const seen = new Set<string>();
        for (let k = 0; k <= steps; k++) {
          const [x, y] = between(a, b, k / steps);
          seen.add(`${Math.floor(x / CELL_M)},${Math.floor(y / CELL_M)}`);
        }
        for (const key of seen) {
          const cell = this.cells.get(key);
          if (cell) cell.push([line, i - 1]);
          else this.cells.set(key, [[line, i - 1]]);
        }
      }
    });
  }

  /** The nearest place on each line within `reach` metres (at most 50) that is no more than `angle` off. */
  near(p: XY, heading: number, reach: number, angle: number): Hit[] {
    const best = new Map<number, Hit>();
    const [cx, cy] = [Math.floor(p[0] / CELL_M), Math.floor(p[1] / CELL_M)];
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (const [n, i] of this.cells.get(`${x},${y}`) ?? []) {
          const { points, along } = this.lines[n];
          const [a, b] = [points[i], points[i + 1]];
          const { t, away } = ontoSegment(p, a, b);
          if (away > reach || away >= (best.get(n)?.away ?? Infinity)) continue;
          const off = turnBetween(heading, Math.atan2(b[1] - a[1], b[0] - a[0]));
          if (Math.min(off, Math.PI - off) > angle) continue;
          best.set(n, { line: n, m: along[i] + t * (along[i + 1] - along[i]), away, at: between(a, b, t), way: off < Math.PI / 2 ? 1 : -1 });
        }
      }
    }
    return [...best.values()];
  }
}
