import type { StyleSpecification } from "maplibre-gl";
import { lightenStyle } from "./tone";

const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const TIMEOUT_MS = 10_000;

const plainStyle = (background: string): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": background } }],
});

/** The background map, or a plain surface when it cannot be loaded, so the lines still show. */
export async function loadStyle(background: string): Promise<{ style: StyleSpecification; hasTiles: boolean }> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(STYLE_URL, { signal: timeout.signal });
    if (!response.ok) throw new Error(`style ${response.status}`);
    return { style: lightenStyle((await response.json()) as StyleSpecification), hasTiles: true };
  } catch {
    return { style: plainStyle(background), hasTiles: false };
  } finally {
    clearTimeout(timer);
  }
}
