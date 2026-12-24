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
