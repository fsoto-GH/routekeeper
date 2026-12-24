/** What the map draws, worked out from a comparison and the decisions so far. */
import type { Comparison, Control, Difference, LatLon } from "../api/types";
import { decisionFor, isChange, toneOf, type Decisions, type Tone } from "../lib/decisions";
import { boundsOf, furthestPoint, metresBetween, middlePoint, type Bounds } from "../lib/geo";
import type { Pattern } from "./mapStyles";

type LineFeature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>;

const lonLat = (line: LatLon[]) => line.map(([lat, lon]) => [lon, lat]);

export function linesFeature(lines: LatLon[][]): LineFeature {
  const coordinates = lines.filter((l) => l.length > 1).map(lonLat);
  return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates } };
}

/** Gaps and skipped sections have no useful ride line, so they are drawn along the route. */
export const drawnLine = (d: Difference): LatLon[] =>
  d.kind === "gap" || d.kind === "skip" ? d.route_line : d.ride_line;

function patternOf(d: Difference, decisions: Decisions): Pattern {
  if (d.kind === "gap" || d.kind === "skip") return "dotted";
  return isChange(d) && decisionFor(d, decisions) === "keep" ? "dashed" : "solid";
}

export function differenceFeatures(differences: Difference[], decisions: Decisions): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: differences
      .filter((d) => drawnLine(d).length > 1)
      .map((d) => ({
        type: "Feature",
        properties: {
          n: d.n,
          tone: toneOf(d, decisions),
          pattern: patternOf(d, decisions),
          width: isChange(d) ? 6 : 4,
        },
        geometry: { type: "LineString", coordinates: lonLat(drawnLine(d)) },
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
    const line = drawnLine(d).length ? drawnLine(d) : [...d.ride_line, ...d.route_line];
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

/** What to show: one difference, or everything. */
export function viewBounds(c: Comparison, selected: number | null): Bounds | null {
  const d = c.differences.find((x) => x.n === selected);
  return (d && boundsOf(d.route_line, d.ride_line)) ?? boundsOf(c.route.track, ...c.ride.lines);
}
