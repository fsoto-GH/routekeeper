/** The routes compared last and the copies looked at last, kept in this browser only. */
import type { RouteSummary } from "../api/types";

export interface RecentRoute {
  id: string;
  name: string;
  length_m: number;
}

const KEYS = { routes: "routekeeper.routes", copies: "routekeeper.copies" };
type Kind = keyof typeof KEYS;
const MOST = 5;

const isRecent = (r: unknown): r is RecentRoute => {
  const { id, name, length_m } = (r ?? {}) as Partial<RecentRoute>;
  return typeof id === "string" && /^\d{1,12}$/.test(id) && typeof name === "string" && typeof length_m === "number";
};

export function recentRoutes(kind: Kind = "routes"): RecentRoute[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEYS[kind]) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isRecent).slice(0, MOST) : [];
  } catch {
    return []; // storage can be blocked, or hold something else
  }
}

export function addRecentRoute({ id, name, length_m }: RouteSummary, kind: Kind = "routes"): void {
  if (!id) return;
  try {
    const others = recentRoutes(kind).filter((r) => r.id !== id);
    localStorage.setItem(KEYS[kind], JSON.stringify([{ id, name, length_m }, ...others].slice(0, MOST)));
  } catch {
    // Not remembered, which is harmless.
  }
}

export function forgetRecentRoutes(): void {
  try {
    localStorage.removeItem(KEYS.routes);
  } catch {
    // Nothing was kept either.
  }
}
