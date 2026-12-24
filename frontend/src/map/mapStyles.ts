/**
 * MapLibre line layers for routekeeper maps. Colours come from the CSS tokens
 * in styles/tokens.css. Lines also differ in width and dash, so the map still
 * works for colour-blind users.
 */
import type {
  CircleLayerSpecification, ExpressionSpecification, FilterSpecification, LineLayerSpecification, SymbolLayerSpecification,
} from "maplibre-gl";

export const ROUTE_SOURCE = "rk-route";
export const RIDE_SOURCE = "rk-ride";
export const DIFFERENCE_SOURCE = "rk-differences";
export const DISTANCE_SOURCE = "rk-distances";
export const CONTROL_SOURCE = "rk-controls";

export type Pattern = "solid" | "dashed" | "dotted" | "removed";

/** Dash lengths are in line widths. Round caps turn a zero-length dash into a dot. */
const DASH: Record<Pattern, number[] | undefined> = {
  solid: undefined,
  dashed: [1.3, 2],
  dotted: [0, 1.8],
  removed: [0, 2.2],
};

export type ReadToken = (name: string) => string;

export const readToken: ReadToken = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const layout: LineLayerSpecification["layout"] = { "line-cap": "round", "line-join": "round" };

/**
 * The layers in drawing order: route, then ride, then differences on top. What the copy leaves out goes
 * under them all, so that a road the route also uses another time still shows as route.
 */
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
  const difference = (pattern: Pattern): LineLayerSpecification => ({
    ...line(`rk-difference-${pattern}`, DIFFERENCE_SOURCE, {
      "line-color": tone,
      "line-width": ["get", "width"],
      ...(DASH[pattern] && { "line-dasharray": DASH[pattern] }),
    }),
    filter: ["==", ["get", "pattern"], pattern],
  });
  return [
    difference("removed"),
    line("rk-route", ROUTE_SOURCE, { "line-color": token("--rk-map-route"), "line-width": 6 }),
    line("rk-ride", RIDE_SOURCE, { "line-color": token("--rk-map-rider"), "line-width": 2 }),
    difference("dashed"),
    difference("dotted"),
    difference("solid"),
  ];
}

export const FIRST_DISTANCE_LAYER = "rk-distance-dots";

/** Every 100 km or miles from far away, down to every one close by. */
const NEAR_ENOUGH: FilterSpecification = [">=", ["get", "step"], ["step", ["zoom"], 100, 7, 20, 9, 10, 11, 5, 13, 1]];

/** Distance marks along the route: a dot, and a label where there is room. Labels need a font from the background map. */
export function distanceLayers(token: ReadToken, hasFont: boolean): (CircleLayerSpecification | SymbolLayerSpecification)[] {
  const dots: CircleLayerSpecification = {
    id: FIRST_DISTANCE_LAYER, type: "circle", source: DISTANCE_SOURCE, filter: NEAR_ENOUGH,
    paint: {
      "circle-radius": 3,
      "circle-color": token("--rk-map-rider"),
      "circle-stroke-color": token("--rk-map-bg"),
      "circle-stroke-width": 1.5,
    },
  };
  const labels: SymbolLayerSpecification = {
    id: "rk-distance-labels", type: "symbol", source: DISTANCE_SOURCE, filter: NEAR_ENOUGH,
    layout: {
      "text-field": ["get", "text"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 13,
      "text-variable-anchor": ["left", "right", "bottom", "top"],
      "text-radial-offset": 0.7,
      "text-justify": "auto",
      "symbol-sort-key": ["-", 0, ["get", "step"]], // round numbers win where there is room for one
    },
    paint: {
      "text-color": token("--rk-map-rider"),
      "text-halo-color": token("--rk-map-bg"),
      "text-halo-width": 2,
    },
  };
  // The control marks are page elements, which the map does not know about. This invisible text takes up
  // the same room (MM stands for the square), and being last it is placed first.
  const controls: SymbolLayerSpecification = {
    id: "rk-control-room", type: "symbol", source: CONTROL_SOURCE,
    layout: {
      "text-field": ["concat", "MM ", ["get", "name"]],
      "text-font": ["Noto Sans Regular"],
      "text-size": 16,
      "text-anchor": "left",
      "text-offset": [-0.7, -0.2],
      "text-max-width": 100,
      "text-allow-overlap": true,
    },
    paint: { "text-opacity": 0 },
  };
  return hasFont ? [dots, labels, controls] : [dots];
}
