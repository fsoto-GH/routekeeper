import { lazy, Suspense, useState } from "react";
import type { LatLon } from "../api/types";
import { ErrorBoundary } from "../components/ErrorBoundary";
import type { Units } from "../lib/units";
import { importMap } from "./importMap";
import type { MapBase } from "./mapData";
import type { RideMapState } from "./rideMap";
import type { MapStatus } from "./RouteMap";
import "./map.css";

const RouteMap = lazy(importMap);

const NOTICE: Partial<Record<MapStatus, string>> = {
  loading: "Loading the map...",
  "no-background": "The background map could not be loaded.",
  failed: "The map cannot be shown here. The list still has every difference.",
};

/** Explains a colour: which line it is, and what it is called here. */
export type LegendItem = [line: "route" | "ride" | "review" | "use" | "removed" | "rail", text: string];

interface Props extends RideMapState {
  base: MapBase;
  legend: LegendItem[];
  units: Units;
  /** Changes whenever the map should go back to what is selected. */
  viewKey: number;
  onSelect: (n: number) => void;
  onPlace?: (at: LatLon, reach_m: number) => void;
  /** One of `places` was picked. */
  onPick?: (key: string) => void;
  onShowWhole: () => void;
}

export function MapPane({ onShowWhole, legend, ...map }: Props) {
  const [status, setStatus] = useState<MapStatus>("loading");
  const [movedIn, setMovedIn] = useState<number | null>(null);
  const works = status !== "failed";
  const away = map.selected !== null || map.spot !== null || movedIn === map.viewKey;

  return (
    <section className="rk-map" aria-label="Map">
      <ErrorBoundary fallback={null} onError={() => setStatus("failed")}>
        <Suspense fallback={null}>
          <RouteMap {...map} onMoved={() => setMovedIn(map.viewKey)} onStatus={setStatus} />
        </Suspense>
      </ErrorBoundary>
      {works && away && (
        <button type="button" className="rk-btn rk-map__whole" onClick={onShowWhole}>
          <span className="rk-wide">Show whole route</span>
          <span className="rk-narrow">Whole route</span>
        </button>
      )}
      <p role="status" className={`rk-map__notice${works ? "" : " rk-map__notice--only"}`}>{NOTICE[status]}</p>
      {works && <Legend items={legend} />}
      {works && (
        <p className="rk-map__credit">
          <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>{" "}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a>, data from{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
        </p>
      )}
    </section>
  );
}

function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="rk-legend">
      {items.map(([line, text]) => <li key={line} data-line={line}>{text}</li>)}
    </ul>
  );
}
