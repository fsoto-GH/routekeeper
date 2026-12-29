import { expect, it } from "vitest";
import type { LatLon } from "../api/types";
import { metresBetween } from "./geo";
import { googleMapsLink, nearestOn } from "./onRoute";

const at = (x: number, y: number): LatLon => [42.5 + y / 111_195, -88.5 + x / (111_195 * Math.cos((42.5 * Math.PI) / 180))];
const route = [at(0, 0), at(1000, 0)];
const ride = [at(0, 40), at(500, 40), at(1000, 40)];

it("finds the closest place on the closest line", () => {
  const found = (x: number, y: number, reach: number) => nearestOn([route, ride], at(x, y), reach);
  expect(metresBetween(found(300, 15, 50)!, at(300, 0))).toBeLessThan(0.1);
  expect(metresBetween(found(300, 30, 50)!, at(300, 40))).toBeLessThan(0.1);
  expect(metresBetween(found(-20, 0, 50)!, at(0, 0))).toBeLessThan(0.1);
  expect(found(300, 100, 50)).toBeNull();
  expect(nearestOn([[], [at(0, 0)]], at(0, 0), 50)).toBeNull();
});

it("links to a pin on Google Maps", () => {
  expect(googleMapsLink([42.123456789, -88.5])).toBe("https://www.google.com/maps/search/?api=1&query=42.123457%2C-88.500000");
});
