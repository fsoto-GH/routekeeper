import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { LatLon } from "../api/types";
import { loadStyle } from "./loadStyle";
import type { MapBase } from "./mapData";
import { readToken } from "./mapStyles";
import { RideMap, type RideMapState } from "./rideMap";

export type MapStatus = "loading" | "ready" | "no-background" | "failed" | "not-loaded";

interface Props extends RideMapState {
  /** The map starts over when this is another object. */
  base: MapBase;
  /** Changes whenever the map should go back to what is selected. */
  viewKey: number;
  onSelect: (n: number) => void;
  onMoved: () => void;
  onPlace?: (at: LatLon, reach_m: number) => void;
  onPick?: (key: string) => void;
  onStatus: (status: MapStatus) => void;
}

/** Loaded on demand: this file brings in the map library. */
export default function RouteMap({ base, viewKey, onSelect, onMoved, onPlace, onPick, onStatus, ...state }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<RideMap | null>(null);
  const latest = useRef({ state, onSelect, onMoved, onPlace, onPick, onStatus });
  latest.current = { state, onSelect, onMoved, onPlace, onPick, onStatus };

  useEffect(() => {
    const container = box.current!;
    let gone = false;
    void loadStyle(readToken("--rk-map-bg")).then(({ style, hasTiles }) => {
      if (gone) return;
      try {
        map.current = new RideMap(container, style, base, latest.current.state, {
          onSelect: (n) => latest.current.onSelect(n),
          onMoved: () => latest.current.onMoved(),
          onPlace: (at, reach_m) => latest.current.onPlace?.(at, reach_m),
          onPick: (key) => latest.current.onPick?.(key),
          onBackground: (ok) => latest.current.onStatus(ok ? "ready" : "no-background"),
        });
        latest.current.onStatus(hasTiles ? "ready" : "no-background");
      } catch {
        container.replaceChildren();
        latest.current.onStatus("failed");
      }
    });
    return () => {
      gone = true;
      map.current?.destroy();
      map.current = null;
    };
  }, [base]);

  const { drawing, selected, view, spot, places, markLabels, label, units, placing } = state;
  useEffect(() => {
    map.current?.update({ drawing, selected, view, spot, places, markLabels, label, units, placing });
  }, [drawing, selected, view, spot, places, markLabels, label, units, placing]);

  useEffect(() => {
    map.current?.show();
  }, [viewKey]);

  return <div ref={box} className="rk-map__canvas" />;
}
