/** What the map draws, worked out from a comparison and the decisions so far. */
import type { Comparison, Control, Difference, LatLon, RouteSummary, Section } from "../api/types";
import { chosenDifferences, decisionFor, isChange, toneOf, type Decisions, type Tone } from "../lib/decisions";
import { boundsOf, furthestPoint, metresBetween, middlePoint, placesAlong, withoutStretches, type Bounds } from "../lib/geo";
import { PER_UNIT, type Units } from "../lib/units";
import type { Pattern } from "./mapStyles";

/** What stays the same for as long as a map is open. */
export interface MapBase {
  /** The route that the distance marks count along. */
  route: Pick<RouteSummary, "track" | "length_m" | "controls">;
  rideLines: LatLon[][];
}

/** What can change while it is open. */
export interface MapDrawing {
  routeLine: LineFeature;
  differences: GeoJSON.FeatureCollection;
  marks: NumberMark[];
}

type LineFeature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>;

/** A line can be two points at the same place. */
const hasLength = (line: LatLon[]) => line.some(([lat, lon]) => lat !== line[0][0] || lon !== line[0][1]);

const lonLat = (line: LatLon[]) => line.map(([lat, lon]) => [lon, lat]);

export function linesFeature(lines: LatLon[][]): LineFeature {
  const coordinates = lines.filter((l) => l.length > 1).map(lonLat);
  return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates } };
}

/** Every line that can be seen, to find out which one was clicked. */
export function drawnLines({ routeLine, differences }: MapDrawing, rideLines: LatLon[][]): LatLon[][] {
  const lines = [routeLine, ...differences.features].flatMap(({ geometry: g }) =>
    g.type === "MultiLineString" ? g.coordinates : g.type === "LineString" ? [g.coordinates] : []);
  return [...lines.map((line) => line.map(([lon, lat]): LatLon => [lat, lon])), ...rideLines];
}

/** The route without the sections that the copy leaves out. Those are drawn as removed instead. */
export function routeFeature({ track, length_m }: Pick<RouteSummary, "track" | "length_m">, differences: Difference[], decisions: Decisions): LineFeature {
  const removed = chosenDifferences(differences, decisions).filter((d) => d.to_m > d.from_m);
  return linesFeature(withoutStretches(track, length_m, removed.map((d) => [d.from_m, d.to_m])));
}

/** Where the number goes. A gap has no ride line and a skipped section only a very short one, so theirs is on the route. */
const markedLine = (d: Difference): LatLon[] =>
  d.kind === "gap" || d.kind === "skip" ? d.route_line : d.ride_line;

/**
 * The lines of one difference. Green is only ever what goes in the copy: the ride's line, while the
 * route section it replaces turns into faded dots.
 */
function linesOf(d: Difference, decisions: Decisions): { line: LatLon[]; pattern: Pattern }[] {
  if (d.kind === "gap") return [{ line: d.route_line, pattern: "dotted" }];
  const decision = decisionFor(d, decisions);
  const ride = { line: d.ride_line, pattern: isChange(d) && decision === "keep" ? "dashed" : "solid" } as const;
  if (decision === "use") return [{ line: d.route_line, pattern: "removed" }, ride];
  // Not ridden and not decided: without this there would be almost nothing to see.
  if (d.kind === "skip" && !decision) return [{ line: d.route_line, pattern: "dotted" }, ride];
  return [ride];
}

export function differenceFeatures(differences: Difference[], decisions: Decisions): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: differences.flatMap((d) =>
      linesOf(d, decisions)
        .filter(({ line }) => line.length > 1)
        .map(({ line, pattern }) => ({
          type: "Feature" as const,
          properties: {
            n: d.n,
            tone: pattern === "removed" ? "quiet" : toneOf(d, decisions),
            pattern,
            width: isChange(d) && pattern !== "removed" ? 6 : 4,
          },
          geometry: { type: "LineString" as const, coordinates: lonLat(line) },
        })),
    ),
  };
}

/** Each of these divides the one before, so zooming in only ever adds marks. */
const DISTANCE_STEPS = [100, 20, 10, 5, 1];

/** A mark at every whole kilometre or mile of the route. `step` says how far apart marks like it are. */
export function distanceFeatures({ track, length_m }: Pick<RouteSummary, "track" | "length_m">, units: Units): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: placesAlong(track, length_m, PER_UNIT[units]).map(([lat, lon], i) => ({
      type: "Feature",
      properties: { text: `${i + 1} ${units}`, step: DISTANCE_STEPS.find((s) => (i + 1) % s === 0) },
      geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
}

/** Where the controls' names are, so that distance labels keep clear of them. */
export function controlFeatures(controls: Control[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: controlMarks(controls).map(({ name, at: [lat, lon] }) => ({
      type: "Feature", properties: { name }, geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
}

export interface NumberMark {
  n: number;
  at: LatLon;
  tone: Tone;
}

export function numberMarks(differences: Difference[], decisions: Decisions): NumberMark[] {
  return differences.flatMap((d) => {
    const line = markedLine(d).length ? markedLine(d) : [...d.ride_line, ...d.route_line];
    if (!line.length) return [];
    const offRoute = line === d.ride_line && d.route_line.length > 0;
    return [{ n: d.n, tone: toneOf(d, decisions), at: offRoute ? furthestPoint(line, d.route_line) : middlePoint(line) }];
  });
}

export interface ControlMark {
  name: string;
  at: LatLon;
}

/** One mark per place: the first and last control of a loop are often the same spot. */
export function controlMarks(controls: Control[], togetherM = 150): ControlMark[] {
  const marks: ControlMark[] = [];
  for (const c of controls) {
    const at: LatLon = [c.lat, c.lon];
    const same = marks.find((m) => metresBetween(m.at, at) < togetherM);
    if (!same) marks.push({ name: c.name, at });
    else if (!same.name.split(", ").includes(c.name)) same.name += `, ${c.name}`;
  }
  return marks;
}

export const comparisonDrawing = (route: RouteSummary, differences: Difference[], decisions: Decisions): MapDrawing => ({
  routeLine: routeFeature(route, differences, decisions),
  differences: differenceFeatures(differences, decisions),
  marks: numberMarks(differences, decisions),
});

/** A copy: what it shares with the original in blue, its changes in green, and what it left out as dots. */
export function changesDrawing(copy: RouteSummary, sections: Section[]): MapDrawing {
  const features = sections.flatMap((s) => [
    { line: s.original_line, tone: "quiet", pattern: "removed", width: 4 },
    { line: s.line, tone: "use", pattern: "solid", width: 6 },
  ].filter(({ line }) => hasLength(line)).map(({ line, ...properties }) => ({
    type: "Feature" as const,
    properties: { n: s.n, ...properties },
    geometry: { type: "LineString" as const, coordinates: lonLat(line) },
  })));
  return {
    routeLine: linesFeature(withoutStretches(copy.track, copy.length_m, sections.filter((s) => s.to_m > s.from_m).map((s) => [s.from_m, s.to_m]))),
    differences: { type: "FeatureCollection", features },
    marks: sections.map((s) => ({ n: s.n, tone: "use", at: middlePoint(s.to_m - s.from_m < s.original_to_m - s.original_from_m ? s.original_line : s.line) })),
  };
}

/** Around one place: close enough to see the turn, far enough to see where it is. */
export function aroundPlace([lat, lon]: LatLon, metres = 180): Bounds {
  const up = metres / 111_320;
  const side = up / Math.cos((lat * Math.PI) / 180);
  return [lon - side, lat - up, lon + side, lat + up];
}

/** What to show: one difference, or everything. */
export function viewBounds(c: Comparison, selected: number | null): Bounds | null {
  const d = c.differences.find((x) => x.n === selected);
  return (d && boundsOf(d.route_line, d.ride_line)) ?? boundsOf(c.route.track, ...c.ride.lines);
}
