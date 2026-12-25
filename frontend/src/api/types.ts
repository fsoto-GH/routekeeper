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

/** A stop on the way or a wrong turn, within a detour. */
export interface SideTrip {
  /** The points between the two places of each cut in `ride_line` can be left out. */
  cuts: [number, number][];
  /** How far along the ride line it starts. */
  at_m: number;
  /** How much shorter the line gets without it. */
  length_m: number;
  /** Out and back along the same road, and not to a control: hardly ever meant for the route. */
  turned_back: boolean;
}

export interface Difference {
  n: number;
  kind: DifferenceKind;
  /** Skips only: the ride went along this stretch, but the route goes over it more times. */
  repeat: boolean;
  from_m: number;
  to_m: number;
  route_m: number;
  ride_m: number;
  max_sep_m: number;
  crosses_start: boolean;
  incomplete: boolean;
  route_line: LatLon[];
  ride_line: LatLon[];
  side_trips: SideTrip[];
  near: Near;
  /** Worked out by the page: `ride_line` is on the roads of the map now, instead of where the GPS was. */
  on_roads?: boolean;
  /** Worked out by the page: the roads along `ride_line`, and a little before and after it. */
  road_names?: RoadStretch[];
}

/** Metres along the ride line. Below 0 and past its end it is on the route. */
export interface RoadStretch {
  from_m: number;
  to_m: number;
  name: string;
}

export interface Comparison {
  route: RouteSummary;
  /** The cue sheet of the route. */
  cues: { text: string; type: string; at_m: number }[];
  /** Its points of interest, which RideWithGPS shows as icons on its map. */
  icons: { text: string; type: string; lat: number; lon: number }[];
  ride: { name: string | null; date: string | null; length_m: number; lines: LatLon[][] };
  direction: "forward" | "reverse";
  start_m: number | null;
  coverage_pct: number;
  differences: Difference[];
}

export interface CopyRequest {
  route: string;
  length_m: number;
  name: string;
  /** One per try, so a request the browser sends twice makes one route. */
  attempt: string;
  /** Otherwise it is public. */
  private: boolean;
  changes: (Pick<Difference, "from_m" | "to_m" | "ride_line"> & { on_roads: boolean; names: RoadStretch[] })[];
  /** Railroad crossings to warn about. `at_m` is along the new line. */
  crossings: { at_m: number; lat: number; lon: number; text: string; cue: boolean; icon: boolean }[];
  /** Controls that get an icon on the map of RideWithGPS, because the original has none there. */
  control_icons: { lat: number; lon: number; text: string }[];
}

export interface CueNote {
  /** Lasts until the cue is changed. */
  id: string;
  text: string;
  type: string;
  at_m: number;
  lat: number;
  lon: number;
}

export type Visibility = "public" | "private";

export interface Copy {
  id: string;
  url: string;
  name: string;
  length_m: number;
  /** What was asked for. */
  visibility: Visibility;
  /** RideWithGPS confirmed it. */
  visibility_ok: boolean;
  cues_ok: boolean;
}

/** One change in a copy. Distances without "original" are along the copy. */
export interface Section {
  n: number;
  from_m: number;
  to_m: number;
  original_from_m: number;
  original_to_m: number;
  line: LatLon[];
  original_line: LatLon[];
  near: Near;
}

export interface Changes {
  copy: RouteSummary;
  original: RouteSummary;
  /** As it is on RideWithGPS now. Null for anything in between. */
  visibility: Visibility | null;
  /** The copy was made here, so its cues can be changed here. */
  editable: boolean;
  /** The original has cues and the copy has none. */
  no_cues: boolean;
  sections: Section[];
  /** Every cue of the copy. */
  cues: CueNote[];
  new_cues: CueNote[];
  edited_cues: (CueNote & { was: string })[];
  check_cues: CueNote[];
  /** Places and distances of these are on the original. */
  removed_cues: CueNote[];
  /** Points of interest of the copy that the original does not have. */
  new_icons: { text: string; type: string; lat: number; lon: number; at_m: number }[];
  lost_controls: { text: string; lat: number; lon: number }[];
}

export type CueEdit = { id: string; action: "edit"; text: string; type: string } | { id: string; action: "remove" } | ({ action: "add" } & Omit<CueNote, "id">);

export interface CuesRequest {
  copy: string;
  /** Empty when the copy says itself which route it came from. */
  original: string;
  attempt: string;
  cues: CueEdit[];
}

/** Where the ride comes from: a ride on RideWithGPS or uploaded files. */
export type RideSource = { trip: string } | { files: File[] };
