/** Arrowheads that show which way each line goes. */
import type { ExpressionSpecification, SymbolLayerSpecification } from "maplibre-gl";
import { DIFFERENCE_SOURCE, RIDE_SOURCE, ROUTE_SOURCE, type ReadToken } from "./mapStyles";

export const ARROW_PIXEL_RATIO = 2;
const SIZE = 18;

/** One picture for each colour a line can have. The dark edge keeps it visible on its own line. */
const COLORS = {
  "rk-arrow-route": "--rk-map-route",
  "rk-arrow-ride": "--rk-map-rider",
  "rk-arrow-review": "--rk-map-pending",
  "rk-arrow-use": "--rk-map-accepted",
  "rk-arrow-quiet": "--rk-map-rejected",
};

function drawArrow(color: string, edge: string): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE * ARROW_PIXEL_RATIO;
  const c = canvas.getContext("2d")!;
  c.scale(ARROW_PIXEL_RATIO, ARROW_PIXEL_RATIO);
  // Points right: the map turns it along the line.
  c.beginPath();
  c.moveTo(4, 3);
  c.lineTo(15, 9);
  c.lineTo(4, 15);
  c.lineTo(7, 9);
  c.closePath();
  c.lineJoin = "round";
  c.lineWidth = 3;
  c.strokeStyle = edge;
  c.stroke();
  c.fillStyle = color;
  c.fill();
  return c.getImageData(0, 0, canvas.width, canvas.height);
}

export const arrowImages = (token: ReadToken): [string, ImageData][] =>
  Object.entries(COLORS).map(([name, color]) => [name, drawArrow(token(color), token("--rk-map-bg"))]);

/** The last layer gets its place first, so where lines share a road the difference's arrow wins, then the ride's. */
export function arrowLayers(): SymbolLayerSpecification[] {
  const along = (source: string, image: string | ExpressionSpecification): SymbolLayerSpecification => ({
    id: `${source}-arrows`,
    type: "symbol",
    source,
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 120,
      "icon-image": image,
      "icon-rotation-alignment": "map",
      "icon-padding": 6,
    },
  });
  return [
    along(ROUTE_SOURCE, "rk-arrow-route"),
    along(RIDE_SOURCE, "rk-arrow-ride"),
    { ...along(DIFFERENCE_SOURCE, ["concat", "rk-arrow-", ["get", "tone"]]), filter: ["!=", ["get", "pattern"], "removed"] },
  ];
}
