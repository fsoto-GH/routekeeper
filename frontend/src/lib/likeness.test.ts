import { expect, it } from "vitest";
import { comparison, difference } from "../test/fixture";
import { riddenShare, sameShare } from "./likeness";
import { likenessText } from "./wording";

const { length_m } = comparison.route;

it("is the same until something is chosen", () => {
  expect(sameShare(length_m, [])).toBe(1);
  expect(riddenShare(comparison, [])).toBeCloseTo(0.965, 6);
});

it("drops for a removed section, an added one, and a replaced one", () => {
  const change = (route_m: number, ride_m: number) => sameShare(10_000, [difference(3, { route_m, ride_m })]);
  expect(change(1000, 0)).toBeCloseTo(0.9);
  expect(change(0, 2500)).toBeCloseTo(0.8);
  expect(change(1000, 1000)).toBeCloseTo(0.9);
});

it("reaches all of the copy when every change is used and nothing else is missing", () => {
  const c = { route: { ...comparison.route, length_m: 10_000 }, coverage_pct: 80 };
  const both = [difference(3, { route_m: 1500, ride_m: 2000 }), difference(5, { route_m: 500, ride_m: 0 })];
  expect(riddenShare(c, both.slice(0, 1))).toBeCloseTo(10_000 / 10_500);
  expect(riddenShare(c, both)).toBe(1);
  // An out and back from a place that was ridden anyway.
  expect(riddenShare({ ...c, coverage_pct: 100 }, [difference(1, { route_m: 50, ride_m: 900 })])).toBe(1);
});

it("does not round a small change away", () => {
  expect(likenessText(comparison, {})).toBe("You rode 96.5% of the route.");
  const small = { ...comparison, coverage_pct: 100, differences: [difference(3, { route_m: 20, ride_m: 20 })] };
  expect(likenessText(small, { 3: "use" })).toBe("The copy is 99.9% the same as the original, and you rode 100% of it.");
});
