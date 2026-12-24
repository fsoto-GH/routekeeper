import { Component, lazy, Suspense, useState, type ReactNode } from "react";
import type { Comparison } from "../api/types";
import { toneOf, type Decisions } from "../lib/decisions";
import { importMap } from "./importMap";
import type { MapStatus } from "./RouteMap";
import "./map.css";

const RouteMap = lazy(importMap);

const NOTICE: Partial<Record<MapStatus, string>> = {
  loading: "Loading the map...",
  "no-background": "The background map could not be loaded.",
  failed: "The map cannot be shown here. The list still has every difference.",
};

class MapBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface Props {
  comparison: Comparison;
  decisions: Decisions;
  selected: number | null;
  markLabels: Record<number, string>;
  label: string;
  viewKey: number;
  onSelect: (n: number) => void;
  onShowWhole: () => void;
}

export function MapPane({ onShowWhole, ...map }: Props) {
  const [status, setStatus] = useState<MapStatus>("loading");
  const [movedIn, setMovedIn] = useState<number | null>(null);
  const works = status !== "failed";
  const away = map.selected !== null || movedIn === map.viewKey;

  return (
    <section className="rk-map" aria-label="Map">
      <MapBoundary onError={() => setStatus("failed")}>
        <Suspense fallback={null}>
          <RouteMap {...map} onMoved={() => setMovedIn(map.viewKey)} onStatus={setStatus} />
        </Suspense>
      </MapBoundary>
      {works && away && (
        <button type="button" className="rk-btn rk-map__whole" onClick={onShowWhole}>
          <span className="rk-wide">Show whole route</span>
          <span className="rk-narrow">Whole route</span>
        </button>
      )}
      <p role="status" className={`rk-map__notice${works ? "" : " rk-map__notice--only"}`}>{NOTICE[status]}</p>
      {works && <Legend comparison={map.comparison} decisions={map.decisions} />}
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

/** Explains only the colours that are on the map now. */
function Legend({ comparison, decisions }: Pick<Props, "comparison" | "decisions">) {
  const tones = new Set(comparison.differences.map((d) => toneOf(d, decisions)));
  return (
    <ul className="rk-legend">
      <li data-line="route">Route</li>
      <li data-line="ride">Your ride</li>
      {tones.has("review") && <li data-line="review">To review</li>}
      {tones.has("use") && <li data-line="use">In the copy</li>}
    </ul>
  );
}
