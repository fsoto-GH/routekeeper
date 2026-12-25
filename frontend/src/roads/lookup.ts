/** Looks things up on the road map. Fetched on demand, because it brings in the tile reader. */
import type { Difference, LatLon, RouteSummary } from "../api/types";
import { stretchOf } from "../lib/geo";
import { findCrossings, type Crossing } from "./crossings";
import { followRoads, nameAfter, type Followed } from "./follow";
import { roadsNear } from "./tiles";

const AROUND_M = 150;
const WHOLE_ROUTE_TILES = 1200; // about 1900 km and 45 MB; OpenFreeMap allows 50 MB at a time

type OnRoute = Pick<RouteSummary, "track" | "length_m">;

/** The ride's line of a difference, put on the roads of the map. Null when it is better left alone. */
export async function followDifference({ track, length_m }: OnRoute, d: Difference, room: [number, number]): Promise<Followed | null> {
  const part = (from: number, to: number) => (to - from > 1 ? stretchOf(track, length_m, from, to) : []);
  const before = part(Math.max(0, d.from_m - AROUND_M), d.from_m);
  const after = part(d.to_m, Math.min(length_m, d.to_m + AROUND_M));
  // The server joins the line to the route at exactly these places.
  const line: LatLon[] = [before[before.length - 1] ?? d.ride_line[0], ...d.ride_line.slice(1, -1), after[0] ?? d.ride_line[d.ride_line.length - 1]];
  return followRoads(line, before, after, await roadsNear([...before, ...line, ...after]), room);
}

/** The road that a turn on a route goes onto. */
export async function roadAfterTurn({ track, length_m }: OnRoute, at_m: number): Promise<string | null> {
  const from = Math.max(0, at_m - AROUND_M);
  const line = stretchOf(track, length_m, from, Math.min(length_m, at_m + AROUND_M));
  const followed = followRoads(line, [], [], await roadsNear(line));
  return followed && nameAfter(followed.names, at_m - from);
}

/** Where the whole route crosses railroad tracks. */
export async function crossingsOn({ track, length_m }: OnRoute): Promise<Crossing[]> {
  const { rails, roads } = await roadsNear(track, WHOLE_ROUTE_TILES);
  return findCrossings(track, length_m, rails, roads);
}
