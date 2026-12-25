import { describe, expect, it } from "vitest";
import { comparison, difference } from "../test/fixture";
import { chosenDifferences, copyLength, decisionFor, nextToDecide, toggleDecision, toneOf, undecided } from "./decisions";

const { differences, route } = comparison;

describe("decisions", () => {
  it("starts undecided for changes, on keep for stops and spurs, and without a choice for gaps", () => {
    expect(decisionFor(difference(3), {})).toBeUndefined();
    expect(decisionFor(difference(3, { kind: "skip" }), {})).toBeUndefined();
    expect(decisionFor(difference(1), {})).toBe("keep");
    expect(decisionFor(difference(2), {})).toBe("keep");
    expect(decisionFor(difference(4), { 4: "use" })).toBeUndefined();
    expect(undecided(differences, {}).map((d) => d.n)).toEqual([3, 5]);
  });

  it("cannot decide on a change through the start, and does not wait for it", () => {
    const through = difference(5, { crosses_start: true });
    expect(decisionFor(through, { 5: "use" })).toBeUndefined();
    expect(toneOf(through, {})).toBe("quiet");
    expect(undecided([difference(3), through], {}).map((d) => d.n)).toEqual([3]);
    expect(chosenDifferences([through], { 5: "use" })).toEqual([]);
  });

  it("goes on to the next one along the route, then back to those passed over", () => {
    const at = (n: number, from_m: number) => difference(3, { n, from_m });
    const all = [at(1, 1000), difference(2, { from_m: 1500 }), at(3, 2000), at(4, 3000)];
    const next = (n: number, decided: number[]) => nextToDecide(all.find((d) => d.n === n)!, all, Object.fromEntries(decided.map((k) => [k, "use" as const])))?.n ?? null;
    expect(next(1, [])).toBeNull(); // decide this one first
    expect(next(1, [1])).toBe(3);
    expect(next(4, [3, 4])).toBe(1);
    expect(next(4, [1, 3, 4])).toBeNull();
    expect(next(2, [2])).toBeNull(); // did not need a decision
  });

  it("takes a choice back when it is made twice", () => {
    const once = toggleDecision({}, 3, "use");
    expect(once).toEqual({ 3: "use" });
    expect(toggleDecision(once, 3, "keep")).toEqual({ 3: "keep" });
    expect(toggleDecision(once, 3, "use")).toEqual({});
  });

  it("colours by decision", () => {
    expect(toneOf(difference(3), {})).toBe("review");
    expect(toneOf(difference(3), { 3: "use" })).toBe("use");
    expect(toneOf(difference(3), { 3: "keep" })).toBe("quiet");
    expect(toneOf(difference(1), {})).toBe("quiet");
    expect(toneOf(difference(1), { 1: "use" })).toBe("use");
  });

  it("returns what goes in the copy, in route order, and its length", () => {
    const chosen = chosenDifferences(differences, { 5: "use", 1: "use", 3: "keep", 4: "use" });
    expect(chosen.map((d) => d.n)).toEqual([1, 5]);
    expect(copyLength(route.length_m, chosen)).toBeCloseTo(166191.9 + 417.8 + 1556.7, 1);
  });
});
