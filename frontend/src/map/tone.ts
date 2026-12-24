/**
 * The OpenFreeMap "dark" style is nearly black. This lifts its colours with a
 * tone curve so roads and water can be told apart under the route.
 */
import type { StyleSpecification } from "maplibre-gl";

/** Input and output grey levels, 0 to 255. Levels in between are interpolated. */
const CURVE: [number, number][] = [
  [0, 14],
  [12, 38],
  [20, 54],
  [40, 94],
  [80, 150],
  [120, 155],
  [255, 255],
];

export function liftLevel(level: number): number {
  const v = Math.max(0, Math.min(255, level));
  const i = Math.max(1, CURVE.findIndex(([x]) => x >= v));
  const [[x0, y0], [x1, y1]] = [CURVE[i - 1], CURVE[i]];
  return Math.round(y0 + ((v - x0) / (x1 - x0)) * (y1 - y0));
}

type Rgba = [number, number, number, number];

function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
}

/** Reads the colour forms map styles use: hex, RGB and HSL with or without alpha, and plain black or white. */
export function parseColor(text: string): Rgba | null {
  const t = text.trim().toLowerCase();
  if (t === "black") return [0, 0, 0, 1];
  if (t === "white") return [255, 255, 255, 1];
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? hex.replace(/./g, "$&$&") : hex;
    const [r, g, b, a = 255] = full.match(/../g)!.map((h) => parseInt(h, 16));
    return [r, g, b, a / 255];
  }
  const call = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(t);
  if (!call) return null;
  const n = call[2].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
  if (n.length < 3 || n.some(Number.isNaN)) return null;
  const [r, g, b] = call[1] === "rgb" ? n : fromHsl(((n[0] % 360) + 360) % 360, n[1] / 100, n[2] / 100);
  return [r, g, b, n[3] ?? 1];
}

export function liftColor(text: string): string {
  const c = parseColor(text);
  if (!c) return text;
  const name = "rgba";
  return `${name}(${c.slice(0, 3).map(liftLevel).join(",")},${c[3]})`;
}

/** Colours can sit inside expressions and zoom stops, so look at every string. */
function liftValue(value: unknown): unknown {
  if (typeof value === "string") return liftColor(value);
  if (Array.isArray(value)) return value.map(liftValue);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, liftValue(v)]));
  }
  return value;
}

export function lightenStyle(style: StyleSpecification): StyleSpecification {
  const layers = style.layers.map((layer) =>
    layer.paint
      ? {
          ...layer,
          paint: Object.fromEntries(
            Object.entries(layer.paint).map(([k, v]) => [k, k.endsWith("-color") ? liftValue(v) : v]),
          ),
        }
      : layer,
  );
  return { ...style, layers: layers as StyleSpecification["layers"] };
}
