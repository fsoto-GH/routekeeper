export type Point = [number, number];

/**
 * Offsets that keep marks at least `gap` pixels apart, so that each one can be
 * seen and pressed when the map is zoomed out. Marks with room stay in place.
 */
export function spreadOffsets(points: Point[], gap: number, rounds = 40): Point[] {
  const at = points.map(([x, y]): Point => [x, y]);

  const pushApart = (a: Point, b: Point): boolean => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d >= gap - 0.5) return false;
    // Marks on the very same spot part sideways.
    const [ux, uy] = d < 0.01 ? [1, 0] : [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    const push = (gap - d) / 2;
    a[0] -= ux * push;
    a[1] -= uy * push;
    b[0] += ux * push;
    b[1] += uy * push;
    return true;
  };

  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) moved = pushApart(at[i], at[j]) || moved;
    }
    if (!moved) break;
  }
  return at.map(([x, y], i) => [Math.round(x - points[i][0]), Math.round(y - points[i][1])]);
}

export type Side = "right" | "left" | "above" | "below";
type Box = [left: number, top: number, right: number, bottom: number];

const LABEL_H = 22;
const BESIDE = 12; // from the middle of a mark to its label; the same as in map.css
const MARK = 9;
const CIRCLE = 16;

const boxOf = ([x, y]: Point, w: number, side: Side): Box =>
  side === "right" ? [x + BESIDE, y - 19, x + BESIDE + w, y - 19 + LABEL_H]
  : side === "left" ? [x - BESIDE - w, y - 19, x - BESIDE, y - 19 + LABEL_H]
  : side === "above" ? [x - w / 2, y - 11 - LABEL_H, x + w / 2, y - 11]
  : [x - w / 2, y + 11, x + w / 2, y + 11 + LABEL_H];

const around = ([x, y]: Point, r: number): Box => [x - r, y - r, x + r, y + r];
const overlap = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * On which side of its mark each name fits without covering another name, mark or numbered circle.
 * Null when there is no room. The ends of the route go first, because they matter most.
 */
export function placeLabels(marks: Point[], widths: number[], circles: Point[], size: Point): (Side | null)[] {
  const taken = [...marks.map((p) => around(p, MARK)), ...circles.map((p) => around(p, CIRCLE))];
  const out: (Side | null)[] = marks.map(() => null);
  const last = marks.length - 1;
  const order = [...new Set([0, last, ...marks.keys()])].filter((i) => i in marks);
  for (const i of order) {
    for (const side of ["right", "left", "above", "below"] as const) {
      const box = boxOf(marks[i], widths[i], side);
      const seen = marks[i][0] >= 0 && marks[i][0] <= size[0];
      if (seen && (box[0] < 0 || box[2] > size[0])) continue;
      if (taken.some((t) => overlap(t, box))) continue;
      taken.push(box);
      out[i] = side;
      break;
    }
  }
  return out;
}
