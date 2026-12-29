/** The live map: MapLibre objects behind a small interface, so React stays out of the way. */
import { Map as LibreMap, Marker, Popup, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import type { LatLon } from "../api/types";
import { metresBetween, type Bounds } from "../lib/geo";
import { googleMapsLink, nearestOn } from "../lib/onRoute";
import type { Units } from "../lib/units";
import { controlFeatures, controlMarks, distanceFeatures, drawnLines, linesFeature, type MapBase, type MapDrawing } from "./mapData";
import { ARROW_PIXEL_RATIO, arrowImages, arrowLayers } from "./arrows";
import { CONTROL_SOURCE, DIFFERENCE_SOURCE, DISTANCE_SOURCE, distanceLayers, FIRST_DISTANCE_LAYER, lineLayers, readToken, RIDE_SOURCE, ROUTE_SOURCE } from "./mapStyles";
import { placeLabels, spreadOffsets, type Point } from "./spread";

const MAX_ZOOM = 16;
const MARK_GAP_PX = 36;
const CLICK_REACH_PX = 24;
/** How far from a line a click still means that line, for a mouse and for a finger. */
const LINE_REACH_PX = { mouse: 8, finger: 20 };
const NO_PLACES: MapPlace[] = [];

/** A small mark that can be picked, such as a railroad crossing. */
export interface MapPlace {
  key: string;
  at: LatLon;
  label: string;
  /** Filled instead of only an outline. */
  on: boolean;
}

export interface RideMapState {
  drawing: MapDrawing;
  selected: number | null;
  /** What to show: the selected difference, a place, or everything. */
  view: Bounds | null;
  /** A place to point at. */
  spot: LatLon | null;
  places?: MapPlace[];
  /** What each numbered mark is called, by difference number. */
  markLabels: Record<number, string>;
  label: string;
  units: Units;
  /** The next click says where something goes. */
  placing?: boolean;
}

export interface RideMapEvents {
  onSelect: (n: number) => void;
  /** The user dragged or zoomed the map away from what was shown. */
  onMoved: () => void;
  /** A click while placing, and how many metres off a finger or mouse can be. */
  onPlace: (at: LatLon, reach_m: number) => void;
  onPick: (key: string) => void;
  onBackground: (ok: boolean) => void;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function spotElement(): HTMLElement {
  const element = document.createElement("div");
  element.className = "rk-spot";
  element.setAttribute("aria-hidden", "true"); // the list says where it is
  return element;
}

/** What a click on a line offers. Not a new tab at once, because clicks also happen while moving the map. */
function linkElement(at: LatLon): HTMLElement {
  const link = document.createElement("a");
  link.className = "rk-btn";
  link.href = googleMapsLink(at);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open in Google Maps";
  return link;
}

/** Room around the lines, in proportion to the map, and clear of the button at the top. */
function paddingFor(width: number, height: number) {
  const side = Math.min(160, Math.round(Math.min(width, height) * 0.18));
  return { top: Math.max(side, 68), bottom: side, left: side, right: side };
}

export class RideMap {
  private readonly map: LibreMap;
  private readonly marks = new Map<number, { marker: Marker; button: HTMLButtonElement }>();
  private readonly names: { marker: Marker; text: HTMLElement; width: number }[] = [];
  private places: { marker: Marker; button: HTMLButtonElement }[] = [];
  private drawnPlaces: MapPlace[] | undefined;
  private readonly spot = new Marker({ element: spotElement() });
  private styleReady = false;
  private drawn: MapDrawing;
  private drawnUnits: Units;
  private userMoved = false;
  private overLine = false;
  private popup: Popup | null = null;

  /** Throws when the browser cannot draw the map. */
  constructor(
    container: HTMLElement,
    style: StyleSpecification,
    private readonly base: MapBase,
    private state: RideMapState,
    private readonly events: RideMapEvents,
  ) {
    const { route, rideLines } = base;
    const { drawing, units } = state;
    this.drawn = drawing;
    this.drawnUnits = units;
    this.map = new LibreMap({
      container,
      style: {
        ...style,
        sources: {
          ...style.sources,
          [ROUTE_SOURCE]: { type: "geojson", data: drawing.routeLine },
          [RIDE_SOURCE]: { type: "geojson", data: linesFeature(rideLines) },
          [DIFFERENCE_SOURCE]: { type: "geojson", data: drawing.differences },
          [DISTANCE_SOURCE]: { type: "geojson", data: distanceFeatures(route, units) },
          [CONTROL_SOURCE]: { type: "geojson", data: controlFeatures(route.controls) },
        },
        layers: [...style.layers, ...lineLayers(readToken), ...distanceLayers(readToken, Boolean(style.glyphs))],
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
      this.addArrows();
      this.draw();
      this.drawDistances();
    });
    this.map.on("movestart", (e) => {
      // Our own zooms have no original event; mouse, touch, wheel and keys do.
      if (!(e.originalEvent instanceof UIEvent) || e.originalEvent.type === "resize") return;
      this.userMoved = true;
      this.events.onMoved();
    });
    this.map.on("click", ({ lngLat, point, originalEvent }) => {
      if (originalEvent.target instanceof Element && originalEvent.target.closest("button")) return; // a mark
      const at: LatLon = [lngLat.lat, lngLat.lng];
      const reach = (pixels: number) => {
        const beside = this.map.unproject([point.x + pixels, point.y]);
        return metresBetween(at, [beside.lat, beside.lng]);
      };
      if (this.state.placing) this.events.onPlace(at, reach(CLICK_REACH_PX));
      else this.offerLink(at, reach(window.matchMedia("(pointer: coarse)").matches ? LINE_REACH_PX.finger : LINE_REACH_PX.mouse));
    });
    const lines = lineLayers(readToken).map((l) => l.id);
    for (const [event, over] of [["mouseenter", true], ["mouseleave", false]] as const) {
      this.map.on(event, lines, () => {
        this.overLine = over;
        this.setCursor();
      });
    }
    this.map.on("move", () => this.placeNumbers());
    this.map.on("resize", () => {
      // Behind another screen the map has no size, and nothing to fit.
      if (!this.userMoved && this.map.getContainer().clientWidth) this.show(false);
    });
    this.show(false);
    this.update(state);
  }

  /** Follow new lines, wording or units. Does not move the map. */
  update(state: RideMapState): void {
    this.state = state;
    this.map.getCanvas().setAttribute("aria-label", state.label);
    this.setCursor();
    if (state.placing) this.popup?.remove();
    this.map.getContainer().toggleAttribute("data-placing", Boolean(state.placing)); // clicks go through the marks
    this.draw();
    this.drawDistances();
    if (state.spot) this.spot.setLngLat([state.spot[1], state.spot[0]]).addTo(this.map);
    else this.spot.remove();
    this.drawPlaces();
    let moved = false;
    for (const { n, at, tone } of state.drawing.marks) {
      const mark = this.marks.get(n);
      if (!mark) continue;
      const { button, marker } = mark;
      const now = marker.getLngLat();
      if (now.lat !== at[0] || now.lng !== at[1]) {
        marker.setLngLat([at[1], at[0]]); // the line it was on can be left out
        moved = true;
      }
      button.dataset.tone = tone;
      button.setAttribute("aria-label", state.markLabels[n]);
      button.setAttribute("aria-pressed", String(state.selected === n));
    }
    if (moved) this.placeNumbers();
  }

  /** Go to what is selected, or to the whole route. */
  show(animate = true): void {
    const bounds = this.state.view;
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

  private setCursor(): void {
    this.map.getCanvas().style.cursor = this.state.placing ? "crosshair" : this.overLine ? "pointer" : "";
  }

  /** The next click on the map closes it. */
  private offerLink(clicked: LatLon, reach_m: number): void {
    const at = nearestOn(drawnLines(this.state.drawing, this.base.rideLines), clicked, reach_m);
    if (!at) return;
    const link = linkElement(at);
    const popup = new Popup({ closeButton: false, offset: 6, maxWidth: "none" }).setLngLat([at[1], at[0]]).setDOMContent(link).addTo(this.map);
    link.addEventListener("keydown", (e) => e.key === "Escape" && popup.remove());
    this.popup = popup;
  }

  private draw(): void {
    const { drawing } = this.state;
    if (!this.styleReady || drawing === this.drawn) return;
    this.drawn = drawing;
    this.map.getSource<GeoJSONSource>(DIFFERENCE_SOURCE)?.setData(drawing.differences);
    this.map.getSource<GeoJSONSource>(ROUTE_SOURCE)?.setData(drawing.routeLine);
  }

  /** The arrow pictures have to be there before the layers that use them. */
  private addArrows(): void {
    for (const [name, picture] of arrowImages(readToken)) this.map.addImage(name, picture, { pixelRatio: ARROW_PIXEL_RATIO });
    for (const layer of arrowLayers()) this.map.addLayer(layer, FIRST_DISTANCE_LAYER);
  }

  private drawDistances(): void {
    const { units } = this.state;
    if (!this.styleReady || units === this.drawnUnits) return;
    this.drawnUnits = units;
    this.map.getSource<GeoJSONSource>(DISTANCE_SOURCE)?.setData(distanceFeatures(this.base.route, units));
  }

  private addControls(): void {
    for (const { name, at } of controlMarks(this.base.route.controls)) {
      const element = document.createElement("div");
      element.className = "rk-control-mark";
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", name);
      const text = document.createElement("span");
      text.textContent = name;
      element.append(text);
      this.names.push({ marker: new Marker({ element }).setLngLat([at[1], at[0]]).addTo(this.map), text, width: 0 });
    }
    // The names get another width once their font is there.
    void document.fonts?.ready.then(() => {
      for (const n of this.names) n.width = 0;
      this.placeNumbers();
    });
  }

  private addNumbers(): void {
    for (const { n, at } of this.state.drawing.marks) {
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

  private drawPlaces(): void {
    const { places = NO_PLACES } = this.state;
    if (places === this.drawnPlaces) return;
    this.drawnPlaces = places;
    const focused = this.places.findIndex((p) => p.button === document.activeElement);
    for (const { marker } of this.places) marker.remove();
    this.places = places.map(({ key, at, label, on }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "rk-place-mark";
      button.toggleAttribute("data-on", on);
      button.append(document.createElement("span"));
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => this.events.onPick(key));
      button.addEventListener("dblclick", (e) => e.stopPropagation());
      return { button, marker: new Marker({ element: button }).setLngLat([at[1], at[0]]).addTo(this.map) };
    });
    if (focused >= 0) this.places[focused]?.button.focus({ preventScroll: true });
  }

  private placeNumbers(): void {
    const markers = [...this.marks.values()].map((m) => m.marker);
    const pointOf = (m: Marker): Point => {
      const { x, y } = this.map.project(m.getLngLat());
      return [x, y];
    };
    const points = markers.map(pointOf);
    const offsets = spreadOffsets(points, MARK_GAP_PX);
    markers.forEach((m, i) => m.setOffset(offsets[i]));

    const { clientWidth, clientHeight } = this.map.getContainer();
    for (const n of this.names) n.width ||= n.text.offsetWidth;
    const sides = placeLabels(
      this.names.map((n) => pointOf(n.marker)),
      this.names.map((n) => n.width),
      points.map(([x, y], i) => [x + offsets[i][0], y + offsets[i][1]]),
      [clientWidth, clientHeight],
    );
    this.names.forEach(({ text }, i) => (text.dataset.side = sides[i] ?? "none"));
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
