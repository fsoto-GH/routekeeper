import { beforeEach, expect, it, vi } from "vitest";
import { comparison } from "../test/fixture";
import { addRecentRoute, forgetRecentRoutes, recentRoutes } from "./recentRoutes";

const route = (id: string | null) => ({ ...comparison.route, id, name: `Route ${id}` });
const ids = () => recentRoutes().map((r) => r.id);

beforeEach(() => localStorage.clear());

it("keeps the last five, newest first and each once", () => {
  for (const id of ["1", "2", "3", "4", "5", "6", "3"]) addRecentRoute(route(id));
  expect(ids()).toEqual(["3", "6", "5", "4", "2"]);
  expect(recentRoutes()[0]).toEqual({ id: "3", name: "Route 3", length_m: comparison.route.length_m });
  addRecentRoute(route(null));
  expect(ids()).toHaveLength(5);
  forgetRecentRoutes();
  expect(ids()).toEqual([]);
});

it("ignores what it cannot use", () => {
  localStorage.setItem("routekeeper.routes", "{");
  expect(ids()).toEqual([]);
  localStorage.setItem("routekeeper.routes", JSON.stringify([null, { id: "x" }, { id: "7", name: "A", length_m: 1 }]));
  expect(ids()).toEqual(["7"]);
});

it("works without storage", () => {
  vi.stubGlobal("localStorage", undefined);
  expect(ids()).toEqual([]);
  expect(() => addRecentRoute(route("1"))).not.toThrow();
  vi.unstubAllGlobals();
});
