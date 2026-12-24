import type { Comparison, Difference } from "../api/types";
import { copyLength } from "./decisions";

/** A shorter section than this counts as ridden when the rider left it and came back (see backend geo/deviations.py). */
const SAME_PLACE_M = 100;

/** The share of the original that is kept. Added distance lowers it as well as removed distance. */
export function sameShare(routeLength: number, chosen: Difference[]): number {
  const kept = chosen.reduce((sum, d) => sum - d.route_m, routeLength);
  return kept / Math.max(routeLength, copyLength(routeLength, chosen));
}

/** The share of the copy that was ridden. Without choices this is the share of the route. */
export function riddenShare({ route, coverage_pct }: Pick<Comparison, "route" | "coverage_pct">, chosen: Difference[]): number {
  const ridden = chosen.reduce(
    (sum, d) => sum + d.ride_m - (d.route_m < SAME_PLACE_M ? d.route_m : 0),
    (route.length_m * coverage_pct) / 100,
  );
  return Math.min(1, ridden / copyLength(route.length_m, chosen));
}
