import type { Comparison, CopyRequest, Difference, Visibility } from "../api/types";
import type { ControlIcon, Suggestion } from "./copyCrossings";

export const MAX_NAME = 128;
const SUFFIX = " (edited)";

/** The first characters. Cutting a string by itself can leave half an emoji. */
const cut = (text: string, most: number) => Array.from(text).slice(0, most).join("");

/** The route's name with "(edited)", shortened when both do not fit. */
export function defaultCopyName(routeName: string): string {
  return cut(routeName.trim(), MAX_NAME - SUFFIX.length).trimEnd() + SUFFIX;
}

/** Not crypto.randomUUID, which is missing on plain http pages. */
export function newAttempt(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function copyRequest(routeId: string, route: Comparison["route"], name: string, chosen: Difference[], attempt: string, visibility: Visibility = "public", crossings: Suggestion[] = [], controls: ControlIcon[] = []): CopyRequest {
  return {
    route: routeId,
    length_m: route.length_m,
    name: cut(name.trim(), MAX_NAME),
    private: visibility === "private",
    attempt,
    changes: chosen.map(({ from_m, to_m, ride_line, on_roads = false, road_names = [] }) => ({
      from_m, to_m, ride_line, on_roads, names: road_names.filter((n) => n.name.length <= MAX_NAME),
    })),
    crossings: crossings.map(({ at_m, lat, lon, text, cue, icon }) => ({ at_m, lat, lon, text, cue, icon })),
    control_icons: controls.map(({ lat, lon, text }) => ({ lat, lon, text: cut(text, MAX_NAME) })),
  };
}
