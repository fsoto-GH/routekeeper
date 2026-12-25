import type { Difference, SideTrip } from "../api/types";
import { furthestAway } from "./geo";
import { lengthText, type Units } from "./units";

/** The side trips to leave out, by difference number and place in its `side_trips`. */
export type LeftOut = Readonly<Record<number, readonly number[]>>;

/** Wrong turns are left out until the user puts them back. */
export function wrongTurns(differences: readonly Difference[]): LeftOut {
  const of = (d: Difference) => d.side_trips.flatMap((t, i) => (t.turned_back ? [i] : []));
  return Object.fromEntries(differences.map((d) => [d.n, of(d)]));
}

export function toggleSideTrip(leftOut: LeftOut, n: number, trip: number): LeftOut {
  const now = leftOut[n] ?? [];
  return { ...leftOut, [n]: now.includes(trip) ? now.filter((t) => t !== trip) : [...now, trip] };
}

/** The difference with a ride line that goes straight past the side trips that are left out. */
export function withoutSideTrips(d: Difference, trips: readonly number[] = []): Difference {
  const out = d.side_trips.filter((_, i) => trips.includes(i));
  if (!out.length) return d;
  const cuts = out.flatMap((t) => t.cuts);
  const ride_line = d.ride_line.filter((_, i) => !cuts.some(([from, to]) => from < i && i < to));
  return {
    ...d,
    ride_line,
    max_sep_m: Math.min(d.max_sep_m, furthestAway(ride_line, d.route_line)),
    ride_m: d.ride_m - out.reduce((sum, t) => sum + t.length_m, 0),
  };
}

/** "Leave out the side trip at the start (300 ft)". Takes the difference as it came. */
export function sideTripText(d: Difference, trip: SideTrip, units: Units): string {
  const [first, last] = [trip.cuts[0][0], trip.cuts[trip.cuts.length - 1][1]];
  const where = first === 0 ? "at the start" : last === d.ride_line.length - 1 ? "at the end" : `${lengthText(trip.at_m, units)} in`;
  return `Leave out the side trip ${where} (${lengthText(trip.length_m, units)})`;
}
