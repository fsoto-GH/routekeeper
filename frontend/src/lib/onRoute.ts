import type { LatLon } from "../api/types";
import { ontoSegment, planeAround } from "../roads/flat";
import { distancesOn, stretchOf } from "./geo";

export const placeAt = (track: LatLon[], length_m: number, m: number): LatLon => stretchOf(track, length_m, m, m)[0];

const SAME_ROAD_M = 20;
const ANOTHER_PASS_M = 100;

/** Where the route passes a place, in metres along it: once for each pass, or not at all beyond `reach`. */
export function passesOf(track: LatLon[], length_m: number, place: LatLon, reach: number): number[] {
  const points = track.map(planeAround(place).toXY);
  const along = distancesOn(track, length_m);
  const near = points.slice(1).map((b, i) => {
    const { t, away } = ontoSegment([0, 0], points[i], b);
    return { m: along[i] + t * (along[i + 1] - along[i]), away };
  });
  const least = near.reduce((a, b) => Math.min(a, b.away), Infinity);
  if (least > reach) return [];
  const passes: { m: number; away: number }[] = [];
  for (const hit of near) {
    if (hit.away > least + SAME_ROAD_M) continue;
    const last = passes[passes.length - 1];
    if (!last || hit.m - last.m > ANOTHER_PASS_M) passes.push(hit);
    else if (hit.away < last.away) passes[passes.length - 1] = hit;
  }
  return passes.map(({ m }) => m);
}
