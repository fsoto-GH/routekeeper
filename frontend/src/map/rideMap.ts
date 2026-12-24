/** The live map: MapLibre objects behind a small interface, so React stays out of the way. */
import { Map as LibreMap, Marker, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import type { Comparison } from "../api/types";
import type { Decisions } from "../lib/decisions";
import type { Bounds } from "../lib/geo";
import { controlMarks, differenceFeatures, linesFeature, numberMarks, viewBounds } from "./mapData";
import { DIFFERENCE_SOURCE, lineLayers, readToken, RIDE_SOURCE, ROUTE_SOURCE } from "./mapStyles";
import { spreadOffsets } from "./spread";

const MAX_ZOOM = 16;
const MARK_GAP_PX = 36;

export interface RideMapState {
  decisions: Decisions;
  selected: number | null;
  /** What each numbered mark is called, by difference number. */
  markLabels: Record<number, string>;
  label: string;
}

export interface RideMapEvents {
  onSelect: (n: number) => void;
  /** The user dragged or zoomed the map away from what was shown. */
  onMoved: () => void;
  onBackground: (ok: boolean) => void;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Room around the lines, in proportion to the map, and clear of the button at the top. */
function paddingFor(width: number, height: number) {
  const side = Math.min(160, Math.round(Math.min(width, height) * 0.18));
  return { top: Math.max(side, 68), bottom: side, left: side, right: side };
}

export class RideMap {
  private readonly map: LibreMap;
  private readonly marks = new Map<number, { marker: Marker; button: HTMLButtonElement }>();
  private styleReady = false;
  private userMoved = false;

  /** Throws when the browser cannot draw the map. */
  constructor(
    container: HTMLElement,
    style: StyleSpecification,
    private readonly comparison: Comparison,
    private state: RideMapState,
    private readonly events: RideMapEvents,
  ) {
    const { route, ride, differences } = comparison;
    const { decisions } = state;
    this.map = new LibreMap({
      container,
      style: {
        ...style,
        sources: {
          ...style.sources,
          [ROUTE_SOURCE]: { type: "geojson", data: linesFeature([route.track]) },
          [RIDE_SOURCE]: { type: "geojson", data: linesFeature(ride.lines) },
          [DIFFERENCE_SOURCE]: { type: "geojson", data: differenceFeatures(differences, decisions) },
        },
        layers: [...style.layers, ...lineLayers(readToken)],
      },
      attributionControl: false, // shown by MapPane, always visible
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.addControls();
    this.addNumbers();
    this.watchBackground(Object.keys(style.sources));

    this.map.once("style.load", () => {
      this.styleReady = true;
      this.drawDecisions();
    });
    this.map.on("movestart", (e) => {
      // Our own zooms have no original event; mouse, touch, wheel and keys do.
      if (!(e.originalEvent instanceof UIEvent) || e.originalEvent.type === "resize") return;
      this.userMoved = true;
      this.events.onMoved();
    });
    this.map.on("move", () => this.placeNumbers());
    this.map.on("resize", () => {
      if (!this.userMoved) this.show(false);
    });
    this.show(false);
    this.update(state);
  }

  /** Follow new decisions, wording or units. Does not move the map. */
  update(state: RideMapState): void {
    this.state = state;
    this.map.getCanvas().setAttribute("aria-label", state.label);
    this.drawDecisions();
    for (const { n, tone } of numberMarks(this.comparison.differences, state.decisions)) {
      const button = this.marks.get(n)?.button;
      if (!button) continue;
      button.dataset.tone = tone;
      button.setAttribute("aria-label", state.markLabels[n]);
      button.setAttribute("aria-pressed", String(state.selected === n));
    }
  }

  /** Go to the selected difference, or to the whole route. */
  show(animate = true): void {
    const bounds: Bounds | null = viewBounds(this.comparison, this.state.selected);
    if (!bounds) return;
    this.userMoved = false;
    const { clientWidth, clientHeight } = this.map.getContainer();
    this.map.fitBounds(bounds, {
      padding: paddingFor(clientWidth, clientHeight),
      maxZoom: MAX_ZOOM,
      animate: animate && !reducedMotion(),
      duration: 900,
    });
    this.placeNumbers();
  }

  destroy(): void {
    this.map.remove();
  }

  private drawDecisions(): void {
    if (!this.styleReady) return;
    this.map
      .getSource<GeoJSONSource>(DIFFERENCE_SOURCE)
      ?.setData(differenceFeatures(this.comparison.differences, this.state.decisions));
  }

  private addControls(): void {
    for (const { name, at } of controlMarks(this.comparison.route.controls)) {
      const element = document.createElement("div");
      element.className = "rk-control-mark";
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", name);
      const text = document.createElement("span");
      text.textContent = name;
      element.append(text);
      new Marker({ element }).setLngLat([at[1], at[0]]).addTo(this.map);
    }
  }

  private addNumbers(): void {
    for (const { n, at } of numberMarks(this.comparison.differences, this.state.decisions)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "rk-number-mark";
      const circle = document.createElement("span");
      circle.textContent = String(n);
      button.append(circle);
      button.setAttribute("aria-label", this.state.markLabels[n]);
      button.addEventListener("click", () => this.events.onSelect(n));
      button.addEventListener("dblclick", (e) => e.stopPropagation());
      const marker = new Marker({ element: button }).setLngLat([at[1], at[0]]).addTo(this.map);
      this.marks.set(n, { marker, button });
    }
  }

  private placeNumbers(): void {
    const markers = [...this.marks.values()].map((m) => m.marker);
    const offsets = spreadOffsets(
      markers.map((m) => {
        const { x, y } = this.map.project(m.getLngLat());
        return [x, y];
      }),
      MARK_GAP_PX,
    );
    markers.forEach((m, i) => m.setOffset(offsets[i]));
  }

  /** The background counts as missing when no tile of the current view arrived. */
  private watchBackground(sources: string[]): void {
    let loaded = 0;
    let failed = 0;
    const isBackground = (id: unknown) => typeof id === "string" && sources.includes(id);
    this.map.on("movestart", () => {
      loaded = failed = 0;
    });
    this.map.on("error", (e) => {
      if (isBackground((e as { sourceId?: unknown }).sourceId)) failed++;
    });
    this.map.on("sourcedata", (e) => {
      if (isBackground(e.sourceId) && e.tile && e.dataType === "source") loaded++;
    });
    this.map.on("idle", () => {
      if (loaded) this.events.onBackground(true);
      else if (failed) this.events.onBackground(false);
    });
  }
}
