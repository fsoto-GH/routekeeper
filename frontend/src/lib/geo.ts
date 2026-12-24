import type { LatLon } from "../api/types";

/** [west, south, east, north] */
export type Bounds = [number, number, number, number];

const M_PER_DEG = 111_320;

export function boundsOf(...lines: LatLon[][]): Bounds | null {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of lines) {
    for (const [lat, lon] of line) {
      w = Math.min(w, lon);
      e = Math.max(e, lon);
      s = Math.min(s, lat);
      n = Math.max(n, lat);
    }
  }
  return w <= e ? [w, s, e, n] : null;
}

/** Flat metres around a latitude; good enough over the length of one difference. */
function flatten(lat0: number) {
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return ([lat, lon]: LatLon): [number, number] => [lon * kx, lat * M_PER_DEG];
}

export function metresBetween(a: LatLon, b: LatLon): number {
  const flat = flatten((a[0] + b[0]) / 2);
  const [ax, ay] = flat(a);
  const [bx, by] = flat(b);
  return Math.hypot(ax - bx, ay - by);
}

function toSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** The point of `line` that is furthest from `other`, where a number is easiest to read. */
export function furthestPoint(line: LatLon[], other: LatLon[]): LatLon {
  const flat = flatten(line[0][0]);
  const base = other.map(flat);
  let best = line[0];
  let bestDistance = -1;
  for (const point of line) {
    const p = flat(point);
    let nearest = Infinity;
    for (let i = 0; i < base.length; i++) nearest = Math.min(nearest, toSegment(p, base[Math.max(0, i - 1)], base[i]));
    if (nearest > bestDistance) [best, bestDistance] = [point, nearest];
  }
  return best;
}

/** The point halfway along a line. */
export function middlePoint(line: LatLon[]): LatLon {
  const steps = line.slice(1).map((p, i) => metresBetween(line[i], p));
  let left = steps.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < steps.length; i++) {
    if (left <= steps[i] && steps[i] > 0) {
      const t = left / steps[i];
      const [a, b] = [line[i], line[i + 1]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= steps[i];
  }
  return line[0];
}

export interface Sketch {
  path: string;
  /** Turns a place on the route into drawing coordinates. */
  place: (p: LatLon) => [number, number];
}

/** An SVG path of a line, fitted in a box with a margin. */
export function sketchLine(line: LatLon[], width: number, height: number, margin: number, maxPoints = 600): Sketch | null {
  const box = boundsOf(line);
  if (!box || line.length < 2) return null;
  const flat = flatten((box[1] + box[3]) / 2);
  const [x0, y0] = flat([box[1], box[0]]);
  const [x1, y1] = flat([box[3], box[2]]);
  const scale = Math.min((width - 2 * margin) / (x1 - x0 || 1), (height - 2 * margin) / (y1 - y0 || 1));
  const place = (p: LatLon): [number, number] => {
    const [x, y] = flat(p);
    const round = (v: number) => Math.round(v * 10) / 10;
    return [round(width / 2 + (x - (x0 + x1) / 2) * scale), round(height / 2 - (y - (y0 + y1) / 2) * scale)];
  };
  const step = Math.max(1, Math.ceil(line.length / maxPoints));
  const kept = line.filter((_, i) => i % step === 0 || i === line.length - 1);
  return { path: "M" + kept.map((p) => place(p).join(" ")).join("L"), place };
}
