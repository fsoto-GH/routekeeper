/**
 * MapLibre line layers for routekeeper maps. Colours come from the CSS tokens
 * in styles/tokens.css. Lines also differ in width and dash, so the map still
 * works for colour-blind users.
 */
import type { ExpressionSpecification, LineLayerSpecification } from "maplibre-gl";

export const ROUTE_SOURCE = "rk-route";
export const RIDE_SOURCE = "rk-ride";
export const DIFFERENCE_SOURCE = "rk-differences";

export type Pattern = "solid" | "dashed" | "dotted";

/** Dash lengths are in line widths. Round caps turn a zero-length dash into a dot. */
const DASH: Record<Pattern, number[] | undefined> = {
  solid: undefined,
  dashed: [1.3, 2],
  dotted: [0, 1.8],
};

export type ReadToken = (name: string) => string;

export const readToken: ReadToken = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const layout: LineLayerSpecification["layout"] = { "line-cap": "round", "line-join": "round" };

/** The layers in drawing order: route, then ride, then differences on top. */
export function lineLayers(token: ReadToken): LineLayerSpecification[] {
  const line = (id: string, source: string, paint: LineLayerSpecification["paint"]): LineLayerSpecification => ({
    id, type: "line", source, layout, paint,
  });
  const tone: ExpressionSpecification = [
    "match", ["get", "tone"],
    "review", token("--rk-map-pending"),
    "use", token("--rk-map-accepted"),
    token("--rk-map-rejected"),
  ];
  const patterns: Pattern[] = ["dashed", "dotted", "solid"];
  return [
    line("rk-route", ROUTE_SOURCE, { "line-color": token("--rk-map-route"), "line-width": 6 }),
    line("rk-ride", RIDE_SOURCE, { "line-color": token("--rk-map-rider"), "line-width": 2 }),
    ...patterns.map((pattern): LineLayerSpecification => ({
      ...line(`rk-difference-${pattern}`, DIFFERENCE_SOURCE, {
        "line-color": tone,
        "line-width": ["get", "width"],
        ...(DASH[pattern] && { "line-dasharray": DASH[pattern] }),
      }),
      filter: ["==", ["get", "pattern"], pattern],
    })),
  ];
}
