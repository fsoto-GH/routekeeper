import raw from "../../fixtures/comparison.json";
import type { Comparison, Difference } from "../api/types";

/** A real answer of the comparison code, for a made-up route and ride. */
export const comparison = raw as unknown as Comparison;

/** Difference `n` of the fixture, with some values replaced. */
export function difference(n: number, changes: Partial<Difference> = {}): Difference {
  return { ...comparison.differences.find((d) => d.n === n)!, ...changes };
}
