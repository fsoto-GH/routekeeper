/** The web API, as described in API.md. Distances are metres, points are [lat, lon]. */
export type LatLon = [number, number];

export interface Control {
  name: string;
  label: string;
  lat: number;
  lon: number;
  at_m: number;
}

export interface RouteSummary {
  id: string | null;
  name: string;
  url: string | null;
  length_m: number;
  loop: boolean;
  track: LatLon[];
  controls: Control[];
}

export interface Ride {
  id: string;
  name: string;
  date: string | null;
  length_m: number;
}

export interface RidePage {
  rides: Ride[];
  next_page: number | null;
}

export interface Session {
  can_connect: boolean;
  connected: boolean;
  name: string | null;
}

export type DifferenceKind = "detour" | "skip" | "spur" | "controle" | "gap";

export interface Near {
  name: string;
  offset_m: number;
}

export interface Difference {
  n: number;
  kind: DifferenceKind;
  from_m: number;
  to_m: number;
  route_m: number;
  ride_m: number;
  max_sep_m: number;
  crosses_start: boolean;
  incomplete: boolean;
  route_line: LatLon[];
  ride_line: LatLon[];
  near: Near;
}

export interface Comparison {
  route: RouteSummary;
  ride: { name: string | null; date: string | null; length_m: number; lines: LatLon[][] };
  direction: "forward" | "reverse";
  start_m: number | null;
  coverage_pct: number;
  differences: Difference[];
}

/** Where the ride comes from: a ride on RideWithGPS or uploaded files. */
export type RideSource = { trip: string } | { files: File[] };
