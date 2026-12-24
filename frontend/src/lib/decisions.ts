import type { Difference } from "../api/types";

export type Decision = "use" | "keep";
/** What the user chose, by difference number. Missing means nothing was chosen. */
export type Decisions = Readonly<Record<number, Decision>>;
/** How a difference is coloured, in the list and on the map. */
export type Tone = "review" | "use" | "quiet";

/** Detours and skipped sections need a decision; the rest stays out unless chosen. */
export const isChange = (d: Difference) => d.kind === "detour" || d.kind === "skip";
export const canDecide = (d: Difference) => d.kind !== "gap";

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
  return isChange(d) && !decision ? "review" : "quiet";
}

export function undecided(differences: Difference[], decisions: Decisions): Difference[] {
  return differences.filter((d) => isChange(d) && !decisionFor(d, decisions));
}

/** The differences to put in the edited copy, in route order. */
export function chosenDifferences(differences: Difference[], decisions: Decisions): Difference[] {
  return differences.filter((d) => decisionFor(d, decisions) === "use");
}

/** Length of the route once the chosen differences replace their sections. */
export function copyLength(routeLength: number, chosen: Difference[]): number {
  return chosen.reduce((sum, d) => sum + d.ride_m - d.route_m, routeLength);
}
