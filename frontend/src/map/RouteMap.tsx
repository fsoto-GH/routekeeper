import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import { loadStyle } from "./loadStyle";
import type { MapBase } from "./mapData";
import { readToken } from "./mapStyles";
import { RideMap, type RideMapState } from "./rideMap";

export type MapStatus = "loading" | "ready" | "no-background" | "failed";

interface Props extends RideMapState {
  /** The map starts over when this is another object. */
  base: MapBase;
  /** Changes whenever the map should go back to what is selected. */
  viewKey: number;
  onSelect: (n: number) => void;
  onMoved: () => void;
  onStatus: (status: MapStatus) => void;
}

/** Loaded on demand: this file brings in the map library. */
export default function RouteMap({ base, viewKey, onSelect, onMoved, onStatus, ...state }: Props) {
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
        map.current = new RideMap(container, style, base, latest.current.state, {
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
  }, [base]);

  const { drawing, selected, view, spot, markLabels, label, units } = state;
  useEffect(() => {
    map.current?.update({ drawing, selected, view, spot, markLabels, label, units });
  }, [drawing, selected, view, spot, markLabels, label, units]);

  useEffect(() => {
    map.current?.show();
  }, [viewKey]);

  return <div ref={box} className="rk-map__canvas" />;
}
