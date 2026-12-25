import type { Difference } from "../api/types";

export type Decision = "use" | "keep";
/** What the user chose, by difference number. Missing means nothing was chosen. */
export type Decisions = Readonly<Record<number, Decision>>;
/** How a difference is coloured, in the list and on the map. */
export type Tone = "review" | "use" | "quiet";

/** Detours and skipped sections need a decision; the rest stays out unless chosen. */
export const isChange = (d: Difference) => d.kind === "detour" || d.kind === "skip";
/** Not without ride data, and not through the start of a loop: the server cannot copy that. */
export const canDecide = (d: Difference) => d.kind !== "gap" && !d.crosses_start;
/** A change that is still to be made, but only by hand on RideWithGPS. */
export const byHand = (d: Difference) => isChange(d) && d.crosses_start;

/** The decision in effect, including "keep" as the starting point for stops and spurs. */
export function decisionFor(d: Difference, decisions: Decisions): Decision | undefined {
  if (!canDecide(d)) return undefined;
  return decisions[d.n] ?? (isChange(d) ? undefined : "keep");
}

/** Choose, or take the choice back when it was already made. */
export function toggleDecision(decisions: Decisions, n: number, choice: Decision): Decisions {
  const next = { ...decisions };
  if (next[n] === choice) delete next[n];
  else next[n] = choice;
  return next;
}

export function toneOf(d: Difference, decisions: Decisions): Tone {
  const decision = decisionFor(d, decisions);
  if (decision === "use") return "use";
  return needsDecision(d) && !decision ? "review" : "quiet";
}

/** The changes that have to be decided before a copy can be made. */
export const needsDecision = (d: Difference) => isChange(d) && canDecide(d);

export function undecided(differences: Difference[], decisions: Decisions): Difference[] {
  return differences.filter((d) => needsDecision(d) && !decisionFor(d, decisions));
}

/** Where to go once `d` is decided: the next one along the route, and at the end back to those that were passed over. */
export function nextToDecide(d: Difference, differences: Difference[], decisions: Decisions): Difference | null {
  if (!needsDecision(d) || !decisionFor(d, decisions)) return null;
  const left = undecided(differences, decisions).sort((a, b) => a.from_m - b.from_m);
  return left.find((x) => x.from_m >= d.from_m) ?? left[0] ?? null;
}

/** The differences to put in the edited copy, in route order. */
export function chosenDifferences(differences: Difference[], decisions: Decisions): Difference[] {
  return differences.filter((d) => decisionFor(d, decisions) === "use");
}

/** Length of the route once the chosen differences replace their sections. */
export function copyLength(routeLength: number, chosen: Difference[]): number {
  return chosen.reduce((sum, d) => sum + d.ride_m - d.route_m, routeLength);
}
