import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { Comparison } from "../api/types";
import { loadStyle } from "./loadStyle";
import { readToken } from "./mapStyles";
import { RideMap, type RideMapState } from "./rideMap";

export type MapStatus = "loading" | "ready" | "no-background" | "failed";

interface Props extends RideMapState {
  comparison: Comparison;
  /** Changes whenever the map should go back to the selected difference or the whole route. */
  viewKey: number;
  onSelect: (n: number) => void;
  onMoved: () => void;
  onStatus: (status: MapStatus) => void;
}

/** Loaded on demand: this file brings in the map library. */
export default function RouteMap({ comparison, viewKey, onSelect, onMoved, onStatus, ...state }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<RideMap | null>(null);
  const latest = useRef({ state, onSelect, onMoved, onStatus });
  latest.current = { state, onSelect, onMoved, onStatus };

  useEffect(() => {
    const container = box.current!;
    let gone = false;
    void loadStyle(readToken("--rk-map-bg")).then(({ style, hasTiles }) => {
      if (gone) return;
      try {
        map.current = new RideMap(container, style, comparison, latest.current.state, {
          onSelect: (n) => latest.current.onSelect(n),
          onMoved: () => latest.current.onMoved(),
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
  }, [comparison]);

  const { decisions, selected, markLabels, label } = state;
  useEffect(() => {
    map.current?.update({ decisions, selected, markLabels, label });
  }, [decisions, selected, markLabels, label]);

  useEffect(() => {
    map.current?.show();
  }, [selected, viewKey]);

  return <div ref={box} className="rk-map__canvas" />;
}
